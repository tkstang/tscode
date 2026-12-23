# Questions in Cursor replies

Branch `tkstang/reply-asks-<nightly>`, cut from `tkstang/custom-<nightly>` after overview-send. Code is
marked `tkstang/reply-asks`.

Cursor (Grok Build) threads can't raise a T3 question: the driver declares
`supportsStructuredQuestions: false` (`packages/provider-cursor/src/server/capabilities.ts`). A Cursor
thread that waits on Thomas therefore looks finished. This feature reads each one's last reply and lists
the thread under Needs input when the reply asks him something (Thomas, 2026-12-23).

**Remove it when T3 adds question support to that driver.** Check the capability on every upgrade.

## Behavior

- Only the user's own Cursor threads: not subagents, side chats, workflow steps or delegated threads,
  which answer to the agent that started them. Claude and Codex raise real questions.
- The thread shows **Needs you**, the status T3 uses for a wait with no question card, in the sidebar and
  in Home's Inbox. It keeps its place in the list like any waiting thread.
- A new run or settling clears it. Snoozing moves the thread out until it wakes.
- The row menu's **Not waiting on me** clears a wrong guess for that reply. **Waiting on me** brings it back.
- An explicit "Needs you: nothing" wins over any optional follow-up the reply offers.

## How it works

Thread shells carry no message text (`latestVisibleMessage` is always null), so `replyAsksReader.ts` reads
`getThreadProjection` with `runs` and `messages`, the bounded read Home's Overview uses: no chat
subscription and no visit mark. Each window reads once per finished run, three at a time, and the first answer is kept
in `localStorage["tkstang:reply-asks:v1"]` (the newest 1,000 threads). A read that fails or finds no reply
is tried three times, 30 seconds apart, and again after a reconnect.
`replyAsks.logic.ts` holds the wording rules.

The mark is `replyAsks` on the client's thread shell, set by `markReplyAsk` where the sidebar, its row and
Home read their threads. `isThreadAwaitingUser` and `resolveThreadRequest` in client-runtime honor it.
It is not `hasPendingUserInput`, which would also change snoozing, archiving and the open chat.

## Known gaps

- The rules match English wording, so they will sometimes be wrong both ways. When unsure they ask: a
  missed question costs more than a false alarm. "Let me know if you want…" is left out on purpose, since
  finished replies often sign off with it.
- If a background wake starts a run after a question and its reply doesn't repeat the question, the mark
  goes away.
- Desktop notifications, the command palette and the mobile app don't show it.
- Records and dismissals are per device.
