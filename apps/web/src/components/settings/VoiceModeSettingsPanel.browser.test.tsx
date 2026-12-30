import "~/index.css";
import { EnvironmentRpcUnavailableError } from "@t3tools/client-runtime/rpc";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as DateTime from "effect/DateTime";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderInstanceMutation,
} from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  answerRpc,
  addFakeThread,
  threadWithHistory,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  PROJECT_ID,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { handsArgs, handsId, locked } from "../voiceMode/voiceHands";
import { readVoiceModeSettings } from "../voiceMode/voiceModeSettings";

// oxlint-disable-next-line t3code/no-mock-soup-in-tests -- the app's fake environment replaces only its connection driver
vi.mock(
  "../../../../../packages/client-runtime/src/connection/driver.ts",
  async (importOriginal) => {
    const [actual, { fakeDriver }, Layer] = await Promise.all([
      importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
      import("../../../test/fakeEnvironment"),
      import("effect/Layer"),
    ]);
    return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
  },
);

it("creates a dedicated locked entry and an empty helper, then refuses to send once its lock is removed", async () => {
  localStorage.clear();
  using _env = installFakeEnvironment([], {
    acceptCommands: true,
    capabilities: { freshContext: true },
  });
  let settings = DEFAULT_SERVER_SETTINGS;
  using _update = answerRpc(
    WS_METHODS.serverUpdateSettings,
    ({
      providerInstanceMutation: change,
    }: {
      providerInstanceMutation: ProviderInstanceMutation;
    }) => {
      if (change.operation !== "create") throw new Error("Must not overwrite providers");
      settings = { ...settings, providerInstances: { [change.instanceId]: change.instance } };
      return Effect.succeed(settings);
    },
  );
  using _config = answerRpc(WS_METHODS.serverGetSettings, () => Effect.succeed(settings));
  await using _app = await openApp("/settings/voice-mode");
  const setup = page.getByRole("button", { name: "Set up Voice Hands" });
  await expect.element(setup).toBeEnabled();
  await setup.click();
  await expect.element(page.getByRole("button", { name: "Disconnect Voice Hands" })).toBeVisible();
  const created = dispatchedCommands().find((c) => c.type === "thread.create");
  expect(created).toMatchObject({
    projectId: PROJECT_ID,
    title: "Voice Hands",
    modelSelection: { model: "claude-sonnet-5-6", options: [{ id: "effort", value: "low" }] },
  });
  if (!created) throw new Error("No thread created");
  expect(useSidebarSpacesStore.getState().hiddenThreadKeys).toContain(
    scopedThreadKey({ environmentId: ENVIRONMENT_ID, threadId: created.threadId }),
  );
  const instanceId = created.modelSelection.instanceId;
  expect(settings.providerInstances[instanceId]).toMatchObject({
    driver: "claudeAgent",
    config: { launchArgs: expect.stringContaining("mcp__*") },
  });
  expect(readVoiceModeSettings().hands).toMatchObject({
    environmentId: ENVIRONMENT_ID,
    threadId: created.threadId,
    instanceId,
  });
  using _projection = answerRpc(ORCHESTRATION_V2_WS_METHODS.getThreadProjection, () =>
    Effect.succeed({
      runs: [],
      messages: [],
      turnItems: [],
      runtimeRequests: [],
      plans: [],
      thread: {
        ...created,
        id: created.threadId,
        providerInstanceId: instanceId,
        archivedAt: null,
      },
    }),
  );
  const { voiceHands } = await import("../voiceMode/voiceHands");
  const target = voiceHands()!;
  const send = (text: string, mayGo = () => true) => target.send(async () => text, mayGo);
  expect(await send("Example")).toHaveProperty("messageId");
  expect(await send("Follow up")).toHaveProperty("messageId");
  {
    const received: string[] = [];
    using _lost = answerRpc(
      ORCHESTRATION_V2_WS_METHODS.dispatchCommand,
      ({ messageId }: { messageId: string }) => {
        received.push(messageId);
        return Effect.fail(
          new EnvironmentRpcUnavailableError({
            environmentId: ENVIRONMENT_ID,
            message: "Lost the acknowledgement.",
            outcomeUnknown: true,
          }),
        );
      },
    );
    const uncertain = await send("Did it arrive?");
    expect(received).toHaveLength(1);
    expect(uncertain).toEqual({ messageId: received[0] });
  }
  let checks = 0;
  expect(await send("Withdrawn before dispatch", () => ++checks === 1)).toEqual({
    error: "cancelled",
  });
  settings = {
    ...settings,
    providerInstances: {
      [instanceId]: { ...settings.providerInstances[instanceId]!, config: { launchArgs: "" } },
    },
  };
  expect(await send("Must not go")).toEqual({ error: "lock" });
  expect(dispatchedCommands().filter((c) => c.type === "message.dispatch")).toMatchObject([
    { text: "Example", freshContext: true, dispatchMode: { type: "queue_after_active" } },
    { text: "Follow up", freshContext: true, dispatchMode: { type: "queue_after_active" } },
  ]);
  const completedAt = DateTime.nowUnsafe();
  addFakeThread({
    ...threadWithHistory(created.threadId, 1, created.modelSelection),
    shell: { latestRunCompletedAt: completedAt, updatedAt: completedAt, lastVisitedAt: null },
  });
  await expect
    .poll(() => dispatchedCommands().filter((c) => c.type === "thread.visit"))
    .toContainEqual(expect.objectContaining({ threadId: created.threadId }));
  await page.getByRole("button", { name: "Disconnect Voice Hands" }).click();
  expect(readVoiceModeSettings().hands).toBeUndefined();
});

it("offers the launch arguments and thread picker instead of replacing another entry", async () => {
  localStorage.clear();
  using _env = installFakeEnvironment([], {
    capabilities: { freshContext: true },
    settings: {
      providerInstances: { "voice-hands": { driver: "claudeAgent", enabled: true, config: {} } },
    },
  });
  await using _app = await openApp("/settings/voice-mode");
  await expect.element(page.getByText(/cannot safely add the provider/)).toBeVisible();
  await expect
    .element(page.getByText(/--restricted --permission-mode.*Read\(\*\*\/\.env\*\)/u))
    .toBeVisible();
  await expect.element(page.getByLabelText("Choose a locked thread")).toBeDisabled();
  expect(dispatchedCommands().some((command) => command.type === "thread.create")).toBe(false);
});

it("signs the helper in through his custom Claude command, and refuses one he no longer uses", async () => {
  localStorage.clear();
  const proxy = {
    driver: ProviderDriverKind.make("claudeAgent"),
    enabled: true,
    displayName: "Claude Proxy",
    config: { binaryPath: "/example/claude-proxy", launchArgs: "" },
  };
  const proxyId = ProviderInstanceId.make("claude_proxy");
  let settings: typeof DEFAULT_SERVER_SETTINGS = {
    ...DEFAULT_SERVER_SETTINGS,
    providerInstances: {
      [proxyId]: proxy,
      // An earlier setup with Claude's own sign-in moves over instead of blocking the button.
      [handsId]: { ...proxy, displayName: "Voice Hands", config: { launchArgs: handsArgs } },
    },
  };
  using _env = installFakeEnvironment([], {
    acceptCommands: true,
    capabilities: { freshContext: true },
    settings: { providerInstances: settings.providerInstances },
  });
  using _update = answerRpc(
    WS_METHODS.serverUpdateSettings,
    ({
      providerInstanceMutation: change,
    }: {
      providerInstanceMutation: ProviderInstanceMutation;
    }) => {
      if (change.operation !== "upsert") throw new Error("Expected an update of the helper");
      settings = {
        ...settings,
        providerInstances: { ...settings.providerInstances, [change.instanceId]: change.instance },
      };
      return Effect.succeed(settings);
    },
  );
  using _config = answerRpc(WS_METHODS.serverGetSettings, () => Effect.succeed(settings));
  await using _app = await openApp("/settings/voice-mode");
  await expect.element(page.getByLabelText("Claude sign-in")).toHaveTextContent("Claude Proxy");
  await page.getByRole("button", { name: "Set up Voice Hands" }).click();
  await expect.element(page.getByRole("button", { name: "Disconnect Voice Hands" })).toBeVisible();
  const helper = settings.providerInstances[handsId];
  expect(helper?.config).toEqual({ binaryPath: "/example/claude-proxy", launchArgs: handsArgs });
  expect(settings.providerInstances[proxyId]).toEqual(proxy);
  expect(locked(helper, settings.providerInstances)).toBe(true);
  expect(locked(helper, { [handsId]: helper! })).toBe(false);
});
