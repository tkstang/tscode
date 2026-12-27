import { expect, it } from "@effect/vitest";
import {
  EnvironmentId,
  MessageId,
  ProjectId,
  RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
import { ORCHESTRATION_V2_WS_METHODS } from "@t3tools/contracts/orchestrationV2";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as SubscriptionRef from "effect/SubscriptionRef";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";

import * as EnvironmentSupervisor from "../../../client-runtime/src/connection/supervisor.ts";
import {
  dismissThreadUserInput,
  respondToThreadUserInput,
  startThreadTurn,
} from "../../../client-runtime/src/operations/commands.ts";
import type { RpcSession } from "../../../client-runtime/src/rpc/session.ts";
import type { AtomCommand } from "@t3tools/client-runtime/state/runtime";
import {
  makeThreadRequestsResolvedAnnouncer,
  onThreadRequestsResolved,
} from "@t3tools/client-runtime/state/thread-requests";
import type { VoiceActRequest } from "./intents.logic.ts";
import { closingAnswers } from "../answerNotes.ts";
import { createVoiceSender, type VoiceSenderPlatform } from "./sender.ts";
import { questionSignature, type VoiceThreadState } from "./voiceReads.logic.ts";

const random = SecureRandom.make((size) => new Uint8Array(size).fill(7));
const target = { environmentId: EnvironmentId.make("studio"), threadId: ThreadId.make("release") };
const ASKING: VoiceThreadState = {
  messages: [],
  runs: [],
  questions: [],
  items: [],
  pending: { kind: "question", requestId: "req-1", answerable: true, questions: [] },
};
const REQUESTS: Record<string, VoiceActRequest> = {
  reply: { kind: "reply", target, text: "Go ahead." },
  answer: {
    kind: "answer",
    target,
    requestId: "req-1",
    signature: questionSignature(ASKING) ?? "",
    answers: { q: "yes" },
  },
  launch: {
    kind: "launch",
    environmentId: "studio",
    projectId: ProjectId.make("atlas"),
    title: "New",
    prompt: "Look into it.",
    modelSelection: { instanceId: ProviderInstanceId.make("codex"), model: "gpt" },
    runtimeMode: "full-access",
  },
};

/** The real operations, behind a queue that holds each command as a thread's earlier one would. */
const setup = Effect.fn("TestVoiceSender.setup")(function* (
  threadShell: VoiceSenderPlatform["threadShell"] = () => null,
  extra: Partial<VoiceSenderPlatform> = {},
) {
  const sent: unknown[] = [];
  const record = (command: unknown) =>
    Effect.sync(() => {
      sent.push(command);
      return { sequence: 1, threadId: target.threadId };
    });
  const session = yield* SubscriptionRef.make(
    Option.some({
      client: {
        [ORCHESTRATION_V2_WS_METHODS.dispatchCommand]: record,
        [ORCHESTRATION_V2_WS_METHODS.launchThread]: record,
      },
    } as unknown as RpcSession),
  );
  const supervisor = { target: { environmentId: "studio" }, session } as never;
  const queue = Promise.withResolvers<void>();
  const waiting = Promise.withResolvers<void>();
  const behind = (
    operation: (
      input: never,
    ) => Effect.Effect<
      unknown,
      Error,
      EnvironmentSupervisor.EnvironmentSupervisor | SecureRandom.SecureRandom
    >,
  ) =>
    ({
      label: "test",
      run: (_registry: unknown, { input }: { input: never }) =>
        Effect.promise(() => {
          waiting.resolve();
          return queue.promise;
        }).pipe(
          Effect.andThen(Effect.suspend(() => operation(input))),
          Effect.provideService(EnvironmentSupervisor.EnvironmentSupervisor, supervisor),
          Effect.provideService(SecureRandom.SecureRandom, random),
        ),
    }) as unknown as AtomCommand<never, never, never>;
  const startTurn = behind(startThreadTurn as never);
  const platform = {
    registry: AtomRegistry.make(),
    commands: {
      startTurn,
      respondToUserInput: behind(respondToThreadUserInput as never),
      dismissUserInput: behind(dismissThreadUserInput as never),
    },
    startComposerTurn: startTurn,
    resendAfterSocketLoss: false,
    mayOperate: () => true,
    mayTriage: () => true,
    threadShell,
    read: async () => ASKING,
    newMessageId: () => MessageId.make("message"),
    newThreadId: () => ThreadId.make("new"),
    ...extra,
  } as unknown as VoiceSenderPlatform;
  return { sent, sender: createVoiceSender(platform), queue, waiting: waiting.promise };
});

it.effect.each(Object.keys(REQUESTS))(
  "stops a %s that was waiting behind another command when the app was left",
  (kind) =>
    Effect.gen(function* () {
      for (const left of [false, true]) {
        const { sent, sender, queue, waiting } = yield* setup();
        let present = true;
        const result = sender.send(REQUESTS[kind]!, () => present);
        yield* Effect.promise(() => waiting);
        present = !left;
        queue.resolve();
        expect(yield* Effect.promise(() => result)).toMatchObject(
          left ? { outcome: "refused", code: "app-not-open" } : { outcome: "sent" },
        );
        expect(sent).toHaveLength(left ? 0 : 1);
      }
    }),
);

it.effect("never answers over what Thomas typed for the question, even as it leaves", () =>
  Effect.gen(function* () {
    let typed = true;
    const { sent, sender, queue } = yield* setup(undefined, { hasUnsentAnswer: () => typed });
    queue.resolve();
    expect(sender.refusal(REQUESTS.answer!)).toBe("typed-answer-unsent");
    expect(sender.refusal(REQUESTS.reply!)).toBeUndefined();
    expect(yield* Effect.promise(() => sender.send(REQUESTS.answer!, () => true))).toEqual({
      outcome: "refused",
      code: "typed-answer-unsent",
    });
    expect(sent).toEqual([]);
    typed = false;
    yield* Effect.promise(() => sender.send(REQUESTS.answer!, () => true));
    expect(sent).toHaveLength(1);
    // Typed while an earlier command of the thread held this one.
    const held = yield* setup(undefined, { hasUnsentAnswer: () => typed });
    const result = held.sender.send(REQUESTS.answer!, () => true);
    yield* Effect.promise(() => held.waiting);
    typed = true;
    held.queue.resolve();
    expect(yield* Effect.promise(() => result)).toMatchObject({ code: "typed-answer-unsent" });
    expect(held.sent).toEqual([]);
  }),
);

it.effect(
  "keeps what Thomas typed after voice's answer left, but only if that answer closed it",
  () =>
    Effect.gen(function* () {
      const unanswered: string[][] = [];
      const stop = onThreadRequestsResolved((event) =>
        unanswered.push([...event.unansweredRequestIds]),
      );
      const later = { ...REQUESTS.answer!, answers: { q: "wait" } } as VoiceActRequest;
      // He changed his answer while the first was on its way: which of the two went, and what closed it.
      for (const [firstGoes, laterGoes, closedBy, kept] of [
        [true, false, "yes", true],
        [true, true, "yes", true],
        [true, true, "wait", true],
        [true, false, "no, from another device", false],
        [false, false, "yes", false],
      ] as const) {
        let deciding = true;
        const sends = [];
        for (const [request, goes] of [
          [REQUESTS.answer!, firstGoes],
          [later, laterGoes],
        ] as const) {
          const { sender, queue, waiting } = yield* setup();
          const result = sender.send(request, () => deciding || goes);
          yield* Effect.promise(() => waiting);
          sends.push({ queue, result });
        }
        deciding = false;
        for (const { queue, result } of sends) {
          queue.resolve();
          yield* Effect.promise(() => result);
        }
        unanswered.length = 0;
        // Announced once, it is let go.
        for (let times = 0; times < 2; times += 1)
          makeThreadRequestsResolvedAnnouncer(
            target.environmentId,
            target.threadId,
          )([{ id: RuntimeRequestId.make("req-1"), status: "resolved", answers: { q: closedBy } }]);
        expect(unanswered).toEqual([kept ? ["req-1"] : [], []]);
      }
      stop();
    }),
);

it.effect("dismisses a question that stopped nobody, and tells a waiting agent to wait", () =>
  Effect.gen(function* () {
    for (const live of [true, false]) {
      const { sent, sender, queue } = yield* setup(undefined, {
        read: async () =>
          live
            ? ASKING
            : ({ ...ASKING, pending: { ...ASKING.pending, responseMode: "message" } } as never),
      });
      queue.resolve();
      yield* Effect.promise(() =>
        sender.send(
          { ...REQUESTS.answer!, closes: "", answers: closingAnswers(["q"], undefined) } as never,
          () => true,
        ),
      );
      expect(sent).toMatchObject([
        live
          ? {
              type: "runtime-request.respond",
              answers: { q: expect.stringContaining("end your turn now") },
            }
          : { type: "thread.user-input.dismiss" },
      ]);
    }
  }),
);

it.effect("lets a message join a running turn, unless Thomas has to act before it goes on", () =>
  Effect.gen(function* () {
    for (const [request, queues, state] of [
      [undefined, false, ASKING],
      [{ blocking: true }, true, ASKING],
      [{ blocking: false }, false, ASKING],
      // The shell shows the newest request, which can hide one that stopped the agent.
      [{ blocking: false }, true, { ...ASKING, held: true }],
      [{ blocking: false }, true, "thread-unavailable"],
      // An older server doesn't say.
      [{}, true, ASKING],
    ] as const) {
      const shell: VoiceSenderPlatform["threadShell"] = () => ({
        runtimeMode: "full-access",
        interactionMode: "default",
        hasPendingApprovals: false,
        hasPendingUserInput: request !== undefined,
        source: {
          pendingRuntimeRequest:
            request === undefined
              ? null
              : {
                  id: RuntimeRequestId.make("req-1"),
                  kind: "user_input",
                  createdAt: DateTime.makeUnsafe(0),
                  ...request,
                },
        },
      });
      const { sent, sender, queue } = yield* setup(shell, { read: async () => state });
      queue.resolve();
      yield* Effect.promise(() => sender.send(REQUESTS.reply!, () => true));
      expect(sent).toMatchObject([
        queues
          ? { dispatchMode: { type: "queue_after_active" } }
          : { dispatchMode: { type: "start_immediately" }, deliveryIntent: "auto" },
      ]);
    }
  }),
);
