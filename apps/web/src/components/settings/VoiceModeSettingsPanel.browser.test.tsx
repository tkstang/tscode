import "~/index.css";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import type { ProviderInstanceMutation } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  answerRpc,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  PROJECT_ID,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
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
  expect(await target.send("Example", true, () => true)).toHaveProperty("messageId");
  let checks = 0;
  expect(await target.send("Withdrawn before dispatch", false, () => ++checks === 1)).toEqual({
    error: "cancelled",
  });
  settings = {
    ...settings,
    providerInstances: {
      [instanceId]: { ...settings.providerInstances[instanceId]!, config: { launchArgs: "" } },
    },
  };
  expect(await target.send("Must not go", false, () => true)).toEqual({ error: "lock" });
  expect(dispatchedCommands().filter((c) => c.type === "message.dispatch")).toMatchObject([
    { text: "Example", freshContext: true, dispatchMode: { type: "queue_after_active" } },
  ]);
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
  await expect.element(page.getByText(/--restricted --permission-mode/)).toBeVisible();
  await expect.element(page.getByLabelText("Choose a locked thread")).toBeDisabled();
  expect(dispatchedCommands().some((command) => command.type === "thread.create")).toBe(false);
});
