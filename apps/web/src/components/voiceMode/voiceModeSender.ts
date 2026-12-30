// Custom (tkstang/voice): the web client's commands for voice's acts. See fork/features/voice.md.
// custom: keep Switchboard questions with a thread snooze (tkstang/snooze-all)
import { withThreadQuestions } from "~/needsYou/threadQuestionSnooze";
import { createVoiceSender } from "@tscode/shared/voice-mode/sender";
import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";

import { newMessageId, newThreadId } from "../../lib/utils";
import { hasUnsentQuestionAnswer } from "../../questionAttachments";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readThreadShell } from "../../state/entities";
import { readEnvironmentScope } from "../../state/session";
import { startComposerTurn, threadEnvironment } from "../../state/threads";
import { threadTriagePermitted } from "../../state/use-orchestration-command";
import { hasUnsentCardAnswer } from "../home/RequestCards";
import { readVoiceThread } from "./voiceModeReads";

export const voiceModeSender = createVoiceSender({
  registry: appAtomRegistry,
  commands: threadEnvironment,
  withThreadQuestions,
  startComposerTurn,
  mayOperate: (environmentId) => readEnvironmentScope(environmentId, AuthOrchestrationOperateScope),
  mayTriage: threadTriagePermitted,
  threadShell: readThreadShell,
  // In the thread, and on the cards of Home and the sidebar, which keep drafts of their own.
  hasUnsentAnswer: (...question) =>
    hasUnsentQuestionAnswer(...question) || hasUnsentCardAnswer(...question),
  read: readVoiceThread,
  newMessageId,
  newThreadId,
});
