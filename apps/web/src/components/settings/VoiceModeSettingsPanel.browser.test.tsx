import "~/index.css";
import { EnvironmentRpcUnavailableError } from "@t3tools/client-runtime/rpc";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useSidebarSpacesStore } from "../sidebar/spaces/sidebarSpacesStore";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts/settings";
import {
  answerRpc,
  CODEX_PROVIDER,
  CLAUDE_PROVIDER,
  dispatchedCommands,
  ENVIRONMENT_ID,
  type FakeDriver,
  installFakeEnvironment,
  PROJECT_ID,
} from "../../../test/fakeEnvironment";
import { openApp } from "../../../test/openApp";
import { voiceDelivery, voiceHands } from "../voiceMode/voiceHands";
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

it("creates a visible full-access thread and follows its current model on queued sends", async () => {
  localStorage.clear();
  using _env = installFakeEnvironment([], {
    acceptCommands: true,
    capabilities: { freshContext: false },
    providers: [CODEX_PROVIDER, CLAUDE_PROVIDER],
    settings: {
      projectSettingsOverrides: {
        [PROJECT_ID]: { defaultModelSelection: { instanceId: "codex", model: "gpt-5.5" } },
      },
    },
  });
  const update = vi.fn(() => Effect.succeed(DEFAULT_SERVER_SETTINGS));
  using _update = answerRpc(WS_METHODS.serverUpdateSettings, update);
  await using _app = await openApp("/settings/voice-mode");
  const setup = page.getByRole("button", { name: "Set up Voice Hands" });
  await expect.element(setup).toBeEnabled();
  await page.getByRole("button", { name: "GPT-5.5" }).click();
  await page.getByRole("option", { name: /GPT-5.4/ }).click();
  await setup.click();
  await expect.element(page.getByRole("button", { name: "Disconnect Voice Hands" })).toBeVisible();
  const created = dispatchedCommands().find((c) => c.type === "thread.create");
  expect(created).toMatchObject({
    projectId: PROJECT_ID,
    title: "Voice Hands",
    runtimeMode: "full-access",
    interactionMode: "default",
    worktreePath: null,
    branch: null,
    modelSelection: { instanceId: "codex", model: "gpt-5.4" },
  });
  if (!created) throw new Error("No thread created");
  expect(update).not.toHaveBeenCalled();
  expect(useSidebarSpacesStore.getState().hiddenThreadKeys).not.toContain(
    scopedThreadKey({ environmentId: ENVIRONMENT_ID, threadId: created.threadId }),
  );
  expect(readVoiceModeSettings().hands).toEqual({
    environmentId: ENVIRONMENT_ID,
    projectId: PROJECT_ID,
    threadId: created.threadId,
  });
  const changed = {
    instanceId: ProviderInstanceId.make("claudeAgent"),
    model: "claude-opus-4-6",
    options: [{ id: "effort", value: "low" }],
  };
  let modelSelection = created.modelSelection;
  let archivedAt: string | null = null;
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
        providerInstanceId: modelSelection.instanceId,
        modelSelection,
        archivedAt,
        deletedAt: null,
      },
    }),
  );
  const target = voiceHands()!;
  const send = (text: string, mayGo = () => true) => target.send(async () => text, mayGo);
  expect(await send("Example")).toHaveProperty("messageId");
  modelSelection = changed;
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
  archivedAt = "2026-04-01T11:00:00Z";
  expect(await send("Must not go")).toEqual({ error: "unavailable" });
  const messages = dispatchedCommands().filter((c) => c.type === "message.dispatch");
  expect(messages).toMatchObject([
    {
      text: "Example",
      modelSelection: created.modelSelection,
      dispatchMode: { type: "queue_after_active" },
    },
    { text: "Follow up", modelSelection: changed, dispatchMode: { type: "queue_after_active" } },
  ]);
  expect(messages.some((message) => message.freshContext)).toBe(false);

  const notification = (runId: string) => voiceDelivery(ENVIRONMENT_ID, created.threadId, runId);
  const delivery = Promise.withResolvers<string | undefined>();
  target.track!(Promise.resolve("voice"), delivery.promise);
  const pending = notification("voice");
  expect(await notification("manual")).toBe(false);
  const visitedAt = "2026-04-01T12:00:00Z";
  delivery.resolve(visitedAt);
  expect(await pending).toBe(true);
  target.track!(Promise.resolve("late"), Promise.resolve(undefined));
  expect(await notification("late")).toBe(false);
  await vi.waitFor(() =>
    expect(dispatchedCommands().filter((c) => c.type === "thread.visit")).toMatchObject([
      { threadId: created.threadId, visitedAt },
    ]),
  );
  await page.getByRole("button", { name: "Disconnect Voice Hands" }).click();
  expect(readVoiceModeSettings().hands).toBeUndefined();
});
