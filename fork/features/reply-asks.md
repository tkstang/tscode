# Blocked threads

Branch `tkstang/reply-asks-<nightly>`, cut from `tkstang/custom-<nightly>` after overview-send. Code is
marked `tkstang/reply-asks`.

A thread that asks Thomas something in its reply, without T3's question card, looks finished. This feature
reads each finished thread's last reply and lists the thread under **Needs you** as **Blocked** when the
reply asks him something. Thomas chose every provider, the section name and the distinction from a card on
2026-12-23.

Cursor (Grok Build) can't raise a card at all: its driver declares `supportsStructuredQuestions: false`
(`packages/provider-cursor/src/server/capabilities.ts`). Claude and Codex can, and hooks on the Macs remind
them to, so for those this is a safety net.

## Behavior

- The section was called Needs input. Its labels say what kind of answer a thread takes: **Input** has a
  question card, **Approval** has an approval, **Blocked** asked in its reply. T3's own **Needs you** label
  (a wait on a manual step) is unchanged.
- **Blocked is not a pending question.** It never sets `hasPendingUserInput`, so messages send normally and
  whatever acts on or skips open question cards ignores it: Bulk send takes a blocked thread. Settle finished
  leaves it alone, since it isn't finished.
- Only the user's own threads: not subagents, side chats, workflow steps or delegated threads, which answer
  to the agent that started them.
- Home's Inbox lists it under Needs you with the same label. It keeps its place in the sidebar list like any
  waiting thread.
- A new run or settling clears it. Snoozing moves the thread out until it wakes.
- The row menu's **Not blocked on me** clears a wrong guess for that reply. **Blocked on me** brings it back.
- What T3 knows for certain wins over the wording: an open card, an approval, a guest request, work still
  running in the background, or a plan the same run
  proposed.
- **Show blocked in Needs you** turns all of it off, on by default and per device: right-click or ⌘-click the
  Needs you heading, the sidebar's Filters menu, or Settings › Custom T3 › Sidebar. Filters has it because
  the heading goes away when only blocked threads were listed. Off also clears Home and stops the reads
  (`localStorage["tkstang:reply-asks:shown"]`).
- **Needs you from all Spaces** brings in other Spaces' real requests only. **Blocked from all Spaces** is its
  own switch, off by default, in the same places ([every-space.md](every-space.md)).
- An explicit "Needs you: nothing" wins over any optional follow-up the reply offers.

## How it works

Thread shells carry no message text (`latestVisibleMessage` is always null), so `replyAsksReader.ts` reads
`getThreadProjection` with `runs`, `messages` and `plans`, the bounded read Home's Overview uses: no chat
subscription and no visit mark. Each window reads once per finished run, three at a time, and the first
answer is kept in `localStorage["tkstang:reply-asks:v1"]` (the newest 1,000 threads). A read that fails or
finds no reply is tried three times, 30 seconds apart, and again after a reconnect.
`replyAsks.logic.ts` holds the wording rules.

The mark is `replyAsks` on the client's thread shell, set by `markReplyAsk` where the sidebar, its row, the
recent-thread switcher and Home read their threads. `isThreadAwaitingUser` and `resolveThreadRequest` in client-runtime honor it.

## Known gaps

- The rules match English wording, so they will sometimes be wrong both ways. When unsure they ask: a
  missed question costs more than a false alarm. "Let me know if you want…" is left out on purpose, since
  finished replies often sign off with it.
- If a background wake starts a run after a question and its reply doesn't repeat the question, the mark
  goes away.
- Desktop notifications, the command palette, the mobile app and voice's "What's waiting on me?" don't
  include it.
- Records and dismissals are per device.
