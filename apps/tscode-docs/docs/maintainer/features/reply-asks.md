---
title: "Blocked threads"
description: "Finding threads that asked for something in a reply, without a question card."
---

# Blocked threads

Code is marked `tkstang/reply-asks`.

A thread that asks something in its reply, without T3's question card, looks finished. This feature
reads each finished thread's last reply and lists the thread under **Needs you** as **Blocked** when the
reply asks the user something, or when its last question closed for another agent's message and wasn't asked again. Decisions live in the `tscode` Meta.

It began on 2026-12-23 as a stopgap for Cursor, after a finished pull request that only needed Thomas's
go-ahead to merge looked the same as a thread that was done. They then asked for a state that covers every
provider: such a thread isn't just finished and unread, there is more to do and it can't go on without
them. It also has to look different from a real question card, because messages and bulk actions behave
differently while a card is open (dec_ivd3v4sgkddl). The names are a working direction: Thomas offered
"Needs you" with "Input or Blocked or something" and has used the build since without asking for others.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and ask
> Thomas.

Cursor (Grok Build) can't raise a card at all: its driver declares `supportsStructuredQuestions: false`
(`packages/provider-cursor/src/server/capabilities.ts`). Claude and Codex can, and hooks on the Macs remind
them to, so for those this is a safety net.

## Behavior

- The section was called Needs input ([needs-input.md](needs-input.md)). Its labels say what kind of answer
  a thread takes: **Input** has a question card, **Approval** has an approval, **Blocked** asked in its
  reply, or lost its question to a message (dec_ivd3v4sgkddl). T3's own **Needs you** label (a wait on a manual step) is unchanged.
- **Blocked is not a pending question.** It never sets `hasPendingUserInput`, so messages send normally and
  whatever acts on or skips open question cards ignores it: Bulk send takes a blocked thread
  (dec_ivd3v4sgkddl). Settle finished leaves it alone, since it isn't finished.
- Only the user's own threads: not subagents, side chats, workflow steps or delegated threads, which answer
  to the agent that started them.
- Outside [Sidebar Inbox](sidebar-inbox.md), everything that counts Needs you counts it: the status strip, the Space dots, the Captains hat and Home's
  Inbox tab. Home's Inbox lists it with the same label and a reply box (dec_udiatiaqqcwh).
- Like any waiting thread it lists even when the Filters would hide it (dec_qaklr4zcd3ht), so an automation
  that ends on a question shows with Show automations off.
- A new run or settling clears it. Snoozing moves the thread out until it wakes.
- **A report stops counting once every listed thread qualifies and is handled.** This was an agent call after
  the user asked “You mean even if I answered everything?” All `Needs you:` lines must form one block, each
  with a detail that starts with a v2 link to another thread. On the phone the link suffices. On the web every target
  must also meet the [panel's relationship rule](needs-you-panel.md#behavior). An unrelated request keeps the mark.
  A separate need of the report's own, a page item, a second linked line under one heading or a request detected after
  the block keeps the mark. A plain request on a continuation line can look like a wrapped description.
  - A loaded, settled thread is handled. Otherwise the user must have written there after the report's run
    ended, and it must have no open question, question card, approval, pending guest message or Blocked reply
    of its own. An answer from the panel counts when it reaches the thread. A snooze alone doesn't count as an answer.
  - Archiving a thread takes it out of the loaded list, so the report keeps its mark until its next reply.
  - An unloaded thread, an unread reply that could still ask something, a circular list or a missing, stale or
    incomplete question list keeps the mark. A new question can bring it back. This changes only the mark.
    The card and panel in chat work as before.
- The row menu's **Not blocked on me** clears a wrong guess for that reply (dec_ivd3v4sgkddl).
  **Blocked on me** brings it back. Home's Inbox has both as buttons.
- **A question closed for a message and not asked again** also counts, whatever the reply says. Switchboard can close
  a question that blocks its agent, to deliver another agent's message, and the agent is told to ask again. If the
  turn ends without a new question, the thread lists as Blocked, so the question can't silently disappear. Stop
  doesn't count, and neither does a close the user has since replied to. T3's own records tell these apart
  (`closedQuestion`): only Switchboard leaves a blocking question cancelled with no answers in a run that completed.
  Nothing extra is stored.
- **A question the user closed with the ✕ of [answer notes](answer-notes.md)** doesn't count, even when the reply
  says it waits on them, until they write. T3's own ✕, on questions the agent works past, changes nothing: that
  agent goes on and may end on something else it needs.
- What T3 knows for certain wins over the wording: an open card, an approval, a request from a thread's
  subagent, a guest's message, work still
  running in the background, or a plan the same run proposed.
- **Show blocked in Needs you**, on by default and per device, decides whether blocked threads list there. Off, only
  real requests do: right-click or ⌘-click the Needs you heading, or use Settings › TS Code › Sidebar, as Thomas asked,
  or the sidebar's Filters menu (dec_ic3qo4xnb7wc). Filters has it because the heading goes away when only
  blocked threads were listed. Off lights the Filters dot and takes blocked threads out of Home
  and every count.
- **Off, a blocked thread keeps its icon in its usual place** (dec_lgyudmunt5rd, 2026-12-27). It used to lose the mark
  too, so with the switch off nothing told it from a finished thread. A closed group's heading and a folded parent's
  arrow show it as well, since the list no longer lifts it out of them. The replies are read either way. Hidden
  threads and automations stay hidden: only Needs you brings them back. A session that fails after the reply shows its
  failure instead of the mark, which also keeps a hidden automation listed.
- **Needs you from all Spaces** brings in other Spaces' real requests only. **Blocked from all Spaces** is its
  own switch, off by default (dec_yaygzmsxodlc), in the Filters menu, the Space drop-down and Settings
  ([every-space.md](every-space.md)).
- An explicit "Needs you: nothing" wins over any optional follow-up the reply offers.
- Only the run's last message counts, even when a stop hook made the agent add to its report. Thomas's hook
  asks an agent that wrote an ask in prose to raise a card or say none is needed, so what follows is the
  verdict (agent call, 2026-12-23). Start keeps the whole report ([home-inbox.md](home-inbox.md)).

## What a blocked thread needs

Code is marked `tkstang/needs-kinds`. Everything was just Blocked, and Thomas wanted to tell apart what he has to do
(dec_ki7m2j4gbem5, 2026-12-27). Agents on his Macs end a turn that needs him with two lines per need, and a blank line between needs:

```text
Needs you: Review + Decide · 5-15 minutes · no rush
D1, pick a layout (reply "D1 A" or "D1 B")
```

- **In the chat** the lines show as a card to answer from: [needs-card.md](needs-card.md).
- **Questions left with Switchboard** take the place of these needs while they are open: [needs-you-panel.md](needs-you-panel.md).
- **Label and icon** come from the most urgent need, one icon per thread (dec_pzcibr5kzdyl): thumb for Approve, fork
  for Decide, hand for Do, eye for Review, all in the indigo of Needs you (dec_dczjdx7apvsv). A need that joins two
  kinds shows the first, which is what the user does first. This applies wherever a row shows its status.
- **Urgency:** what work waits on, then "no rush". Within each, Approve, Decide, Do, Review. An open question card
  or approval always wins. The order was an agents' proposal, shown to Thomas before he approved the build.
- **Times** are "under a minute", "1-5 minutes", "5-15 minutes", "15-30 minutes" and "30+ minutes", with either dash.
  Thomas chose ranges (2026-12-29) because "10+ minutes" held both a quick note to send and an hour of questions. The
  older "a few minutes" and "10+ minutes" are still read, shown as written, and sorted after the range closest to them.
  A build must know a time before agents say it: one it doesn't know shows as no time.
- **Older sessions** write a need on one line, with its words at the end. Both forms are read. A time in other words,
  such as "five minutes", counts as no time.
- **A line of another form** leaves the thread plain Blocked. "Answer on the page" counts as Review + Decide without a
  time. The kinds never decide whether a thread is blocked: the wording rules above do.
- **The last message decides which needs there are.** A stop check can make an agent repeat its lines there without
  their descriptions, so those come from the fuller lines earlier in the same run. A need takes only words that are
  certainly its own: by its label (D1), or because just one earlier need has the same kinds, time and "no rush".
  Otherwise the Inbox shows no words, never another request's.
- **Only the last block counts.** A paragraph of other text ends a block, so an earlier request that is settled, an
  example in a code block and a quoted line don't add needs. Text after the last block doesn't cancel it: whether a
  thread is blocked at all is for the wording rules above.
- **That repeat must not hide the answer.** A collapsed turn keeps the answer above a short sign-off. A last message
  of nothing but these lines now counts as one, however long. T3's server applies its own rule to older pages of a
  thread, which this build can't change, so agents keep the repeat within 260 characters.

`replyNeeds.logic.ts` in `packages/tscode-shared/src/mobileSpaces/` reads and orders them. The records moved to
`tkstang:reply-asks:v3`, so replies already read as asking are read once more. One Thomas had dismissed stays
dismissed, and is read again only if he brings it back. The order and filter of the
[sidebar Inbox](sidebar-inbox.md) use the same needs. Home's Inbox
shows them too, with buttons for one kind ([home-recaps.md](home-recaps.md)).

## How it works

Thread shells carry no message text (`latestVisibleMessage` is always null), so `replyAsksReader.ts` reads
`getThreadProjection` with `runs`, `messages`, `plans` and `runtimeRequests`, the bounded read Home's report uses: no chat
subscription and no visit mark. Each window reads once per finished run, three at a time, and the first
answer is kept in `localStorage["tkstang:reply-asks:v3"]` (the newest 1,000 threads). A read that fails or
finds no reply is tried three times, 30 seconds apart, and again after a reconnect.
`replyAsks.logic.ts` holds the wording rules. It is plain pattern matching on the device: no model reads the
reply.

For a report with links, the v3 record pairs each need with its candidate thread keys before
sorting by urgency. An empty group belongs to the lead and keeps the report open. Older records
can have their links in another order, so with several needs they keep all of them until the
lead's next reply. Dropping them to read again made a waiting lead look finished meanwhile. [Snooze Space](snooze-space.md) hides only the held targets' lines,
even with an incomplete question list.

The web app includes linked targets in its batched launch-link reads, since a settled thread
may have no visible row or question. `remainingReports` looks up the shells by key and compares
`latestUserAuthoredMessageAt` with the report's run completion time. Wakes and other agents' messages don't count.

The mark is `replyAsks` on the client's thread shell, set through `markThread` where the sidebar, its row, the
recent-thread switcher and Home read their threads. `isThreadAwaitingUser` and `resolveThreadRequest` in client-runtime honor it.
With the switch off the sidebar also sets `replyAsksInPlace`, which `isThreadAwaitingUser` (sections and counts) and
`automationThreadNeedsUser` (filters) leave out while the row's status stays; Home and voice get no mark at all.

Whether to show it is `localStorage["tkstang:reply-asks:shown"]` (`"false"`, absent when on).

## Known gaps

- Clicking to approve records no message, so the report can keep its mark until its next reply.
- A plain request above the list isn't detected, so the report can clear without an answer to it.
- A report can clear too early if two machines' clocks differ by a few seconds, a queued message is promoted
  after the report or a disconnected machine's cached thread looks answered. The asking thread still lists
  in **Needs you** when it has an open request.
- After the user's own ✕, nothing the reply asks shows until they write, a new question included. The agent was told to
  end its turn.
- A run read before an update keeps its old verdict. **Not blocked on me** clears it.
- Old threads qualify too, so the first look lists many. Settle them or use **Not blocked on me**.
- The rules match English wording, so they will sometimes be wrong both ways. When unsure they ask: a
  missed question costs more than a false alarm. "Let me know if you want…" is left out on purpose, since
  finished replies often sign off with it.
- If a background wake starts a run after a question and its reply doesn't repeat the question, the mark
  goes away.
- Desktop notifications and the command palette don't include it. [Voice](voice.md) tells only of threads
  whose `Needs you:` lines say what they need.
- Records and dismissals are per device.

## Ports

The phone’s [reader](phone-list.md) keeps reply records and their linked threads in memory. Only dismissals
survive a restart. Clearing a report requires a complete question list read since the app came to the front.
A failed read brings the mark back, even when the questions themselves haven’t changed. A report can
prompt the phone to check a later reply in another Space without adding that thread to the Inbox.
Clearing the report removes it from the swipe view too.

The [card in chat](needs-card.md) uses the same closing lines as the Mac, even when the Inbox’s Blocked
filter is off. A guess from wording alone never makes a card.

## Key files

- `apps/web/src/replyAsks/`: `replyAsks.logic.ts` (rules, tests in `replyAsks.logic.test.ts`),
  `replyAsksReader.ts` (started from `AppRoot.tsx`), `replyAsksStore.ts` (storage, the row menu's items and
  the heading's menu).
- `packages/client-runtime/src/state/`: `models.ts`, `threadList.ts` and `threadStatus.ts`.
- `components/Sidebar.tsx`, `sidebar/SidebarThreadRow.tsx` and `sidebar/SidebarListMarkers.tsx` (under
  `apps/web/src/`).
