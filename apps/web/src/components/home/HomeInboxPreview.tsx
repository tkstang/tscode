// Custom (tkstang/home-inbox): the Inbox's preview of the selected thread. It subscribes only that
// thread, answers its question or approval in place, and keeps a draft a closed question drops.
import { useAtomValue } from "@effect/atom-react";
import { threadErrorText } from "@t3tools/client-runtime/state/threads";
import { useMessages } from "gt-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/models";
import * as Option from "effect/Option";
import type { ReactNode, Ref } from "react";

import { environmentThreadDetails, useEnvironmentThread } from "../../state/threads";
import ChatMarkdown from "../ChatMarkdown";
import { type InboxRow } from "./homeInbox.logic";
import { ApprovalCard, QuestionCard, type RequestCardKeys, UnsentDraft } from "./RequestCards";

export function HomeInboxPreview(props: {
  readonly row: InboxRow;
  readonly shell: EnvironmentThreadShell | undefined;
  readonly project: string | null;
  readonly environment: string | null;
  readonly actions: ReactNode;
  readonly keysRef: Ref<RequestCardKeys | null>;
}) {
  const { row } = props;
  const messages = useMessages();
  const ref = scopeThreadRef(row.environmentId, row.threadId);
  const state = useEnvironmentThread(row.environmentId, row.threadId);
  const pending = useAtomValue(environmentThreadDetails.pendingRequestsAtom(ref));
  const projection = Option.getOrNull(state.data);
  const latest = projection?.messages.findLast((message) => message.role === "assistant");
  const userInput = pending?.userInputs[0];
  const approval = pending?.approvals[0];
  const pendingIds = new Set<string>([
    ...(pending?.userInputs ?? []).map((input) => input.requestId),
    ...(pending?.approvals ?? []).map((entry) => entry.requestId),
  ]);
  const meta = [props.project, props.environment].filter(Boolean).join(" · ");

  return (
    <div
      className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4"
      data-custom="home-inbox-preview"
    >
      <header className="min-w-0">
        <h2 className="truncate text-sm font-semibold">{row.title}</h2>
        {meta ? <p className="truncate text-xs text-muted-foreground">{meta}</p> : null}
      </header>
      {props.actions}
      {/* Only once the thread has loaded, so a reconnect never shows a draft as dropped. */}
      {projection === null ? null : <UnsentDraft threadRef={ref} pendingIds={pendingIds} />}
      {latest ? (
        <div className="min-h-0 overflow-y-auto border-l-2 pl-3 text-sm text-muted-foreground">
          <ChatMarkdown
            text={latest.text}
            cwd={undefined}
            environmentId={row.environmentId}
            threadRef={ref}
            isStreaming={latest.streaming}
          />
        </div>
      ) : projection === null ? (
        <p className="text-xs text-muted-foreground">
          {Option.match(state.error, {
            onNone: () => "Loading…",
            onSome: (error) => threadErrorText(error, messages),
          })}
        </p>
      ) : null}
      {userInput && userInput.questions.length > 0 ? (
        <QuestionCard
          key={userInput.requestId}
          environmentId={row.environmentId}
          threadId={row.threadId}
          request={userInput}
          keysRef={props.keysRef}
        />
      ) : null}
      {approval && !(userInput && userInput.questions.length > 0) ? (
        <ApprovalCard
          key={approval.requestId}
          environmentId={row.environmentId}
          threadId={row.threadId}
          approval={approval}
        />
      ) : null}
    </div>
  );
}
