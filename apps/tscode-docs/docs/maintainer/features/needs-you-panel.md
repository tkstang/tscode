---
title: "Needs you panel"
description: "The questions agents leave open, above the message box until the user answers them."
---

# Needs you panel

Code is marked `tkstang/needs-you-panel`. Decided by Thomas on 2026-12-28; the numbers D6 to D9 are his answers.

**Why.** A question card holds its thread until it is answered, and a question written in a reply scrolls away with it. Agents can now
leave a question with Switchboard's `needs_you` tool and go on working. The question stays where Thomas looks until he answers.

Switchboard keeps the questions (D6) and owns the contract: section 4 of its `needs-you.md` design page. It keeps questions, not
conversations. T3 stays the only place where the answer is said.

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision and update this page in the same change. Contract questions go to Switchboard's
> Area thread.

## Behavior

A [thread or bulk snooze](snooze-all.md) uses the same Switchboard operation as the question clock. Snoozed questions leave the lead’s list too. Only the asking thread has the folded line.

A [Space snooze](snooze-space.md) leaves this panel intact in chat. Home’s detached copy omits held questions, including those linked from a captain.

- **Joined to the top of the message box, as T3's own question is** (dec_xwfosgnisjns). Thomas found the first version, a card of its own, too busy. He
  wanted all of its information kept and a clearer order: one line with **Needs you**, the kind and the time, then the question in bold, its background, and
  the options as a list. The reason for a recommendation stands with its option. The indigo line shows that it isn't T3's question.
- **Several show as a full list or one at a time, as the user chooses** (dec_5mmbw6tttxbl). One at a time works like T3's question: a pick goes on to the next one
  without an answer, and the arrows go back and forth. The choice is per device. A narrow window always shows one at a time, as the phone does.
- **Open on a computer** and normally folded to one line on a narrow window (D7). Folding is remembered per thread on the
  device, also when only the threads under it need something. A new question never overrides that choice.
- **On the web, a link alone never brings in questions** (dec_4gxqatqri4fj, `tkstang/related-questions`). A report used to pull in every open question of a thread it mentioned, including work the reporting thread had nothing to do with.
  A leading link with a machine and thread in the newest list brings a related thread's questions into the main panel once, in report order, after the lead's own. They start open even in a narrow window.
  An unrelated request stays answerable on the [reply card](needs-card.md). Answering the linked thread cannot clear that report's Blocked mark.
- **A lead sees its own Meta's contributors and the leads and contributors of every open Meta below it.** Contributing alone gives no such view. Every open parent counts. A closed Meta stops that path.
  A helper follows its nearest attached thread, so an attachment elsewhere stops inheritance. A thread nested or started under the lead itself still counts, regardless of its Meta.
- **A captain's thread shows its whole [crew's](captains-list.md#crews) questions** (dec_qnm3ri2c6tvm, `tkstang/captain-team`), after its own
  and the listed ones and open like those. They stay in the mate's thread too, and each shows once here. The answer goes to the thread
  that asked. This includes the other threads of a captain looking after threads without a captain.
- **On the Mac, the last pick sends immediately for that thread alone** (Thomas, dec_gxgapag7t3xc, updated for listed questions).
  A click or keyboard pick must leave all that thread’s questions answered by options, even in the one-at-a-time view.
  An open field, empty or filled, leaves that thread for **Send**. Closing an empty field and picking counts again.
  Other threads keep their picks. One at a time, the next unanswered question shows once the sent questions leave.
  Focus follows the pick to the next answer unless the user has moved elsewhere.
  **Send** sends all answers, including partial and folded ones, with a count for folded answers.
  Each thread gets one message with each question quoted above its answer. The message box stays as it is.
  If the user switches threads during the last read, the message queues in the original thread.
- **Only a fresh pick can send.** Reopening with picks, a failed or unconfirmed send, a snooze being saved or a stale list
  leaves the picks for **Send**. The pick handler uses the same `allOptionsPicked` check as the [reply card](needs-card.md).
- **In Home's Inbox, turning a [card](home-cards.md) also sends** the options picked on it, under the same rule.
- **A pencil opens the field for own words,** as on the card (dec_bqrbdi5t7453). At first each question had an open field, which Thomas found too much.
- **First the message, then the close.** A question closed without its message would be lost, so a failed or unconfirmed message closes
  nothing. A failed close is tried again, also after a restart, and never sends the message again.
- **The same answers to the same questions are one message to T3,** whatever window or repeat they come from: its ID is made from them, and
  T3 takes an ID once. T3 also keeps a refusal under its ID, so after one the next try gets the next ID. While one window sends, the
  questions are taken in the others, for five minutes at most.
- **Right before a send the list is read once more.** When a question changed, closed or was snoozed meanwhile, nothing goes to its thread and the
  panel says so. A warning lasts while Switchboard lists any question in that send at the same revision.
  Snooze and Dismiss hide the warning with the question. Undo brings it back. If no affected question is visible
  when the send stops, fails or goes unconfirmed, a toast says why, even in a lead's thread.
  A pick counts for one revision of its question only, so a changed question drops it. When Switchboard doesn't
  answer that read, or another question appears in that thread, an automatic send stops. An explicit **Send** can use the last list.
- **Show brief** (Thomas, dec_ku3frrqiqlwa) opens an optional plain-text explanation on the question itself. It lets the agent keep the choice, recommendation and immediate consequences on the front and put longer tradeoffs on the back. Reading this text never contacts the agent. Only **Ask agent to explain** requests another turn.
  The brief belongs to one question revision. Snoozing, closing or revising it ends the preview. While reading, keep the answer controls mounted and hidden, cancel delayed advances and block card shortcuts and swipes. Turning a card could send a pick. Never include the brief in an answer. Older Switchboard readers can omit the field.
- **Explain asks for more depth without answering** (Thomas, dec_5tpfa4wjzc6t, `tkstang/explain-question`). One click sends the thread that asked a
  message that names his Explain Options skill and says that it is no answer. It doesn't quote the question as an answer does, because agents close
  a question that a message quotes. The other questions go on as before: once T3 has taken the request, that question neither holds up the send after
  the last pick nor comes next one at a time. An option picked before asking is cleared at once, and comes
  back when the request fails. Own words stay.
  T3 takes one such message per revision of a question, also after a reload. It always queues behind a running turn, even where the user's messages
  join it, so the explanation is a reply of its own. The mark on the button is kept until a reload.
- **Dismiss closes a question without telling its thread.** It waits eight seconds, so that Undo can take it back.
- **Snooze puts off one question across devices** (dec_pz6flczwf2jw, user decision). The thread itself stays awake so that
  **Needs you** lists what the user can act on now, including a new question in the same thread.
  Snooze uses the thread's menu and presets, drops the pick and sends nothing to the thread.
  Only the thread that asked has the folded snoozed line, with **Wake** inside. **Undo** wakes it too. Until it wakes, it stays out of
  all counts, including a lead's folded line and the settle warning. Archive and deletion still dismiss it.
- **While Switchboard doesn't answer,** the last list stays, dimmed, with its time. Without an address or token nothing shows and nothing
  complains.
- **Other related questions start hidden** behind “Show 3 in its threads”, in the question list's order. This includes threads started by the lead, delegated to or nested by hand, at any depth (D9), and helpers under a Meta's threads. Detaching breaks that chain. Forks start their own. Answers go straight to the thread that asked. Opening the line goes to the first of them, in the list and one at a time: just adding them behind the arrows looked as if nothing had opened (Thomas, 2026-12-30). The line says Show or Hide with an eye, not a chevron: that promised something would open below it, and the questions join the others instead. Each question of another thread says who asked it.
- **A thread with an open question lists in Needs you,** with its kind and time. The Inbox orders by the quickest first, as before, and the
  section in the regular sidebar does too when the user picks that ([sidebar-sort.md](sidebar-sort.md)). A settled thread lists too, unlike with other
  requests: the question is still open. The questions take the place of the needs its last reply wrote as text, so nothing
  counts twice. **Not blocked on me** is gone while one is open, as it would hide a question that nobody closed.
- **The thread’s own reminders step aside** while it has any questions, including snoozed ones. Unrelated links stay on the card. Otherwise a later reminder would put the same need back in the list and
  show the card again. A new open question still lists the thread. The hand among the message's actions shows the lines
  ([needs-card.md](needs-card.md)). Without questions here they stay.
- **Settling by hand asks first** while a thread has open questions. They stay open.
- **An archived thread has its questions dismissed** after a minute, since Archive has an Undo, and a deleted one at once. Its own record says
  that it is archived. For a deleted one the server gives the same answer as for a thread it never had, so only its event counts. One
  that isn't loaded, or whose machine is offline, is never taken for gone.

Agent calls, not decided by Thomas: the eight seconds and the minute above; the order within the panel (what work waits on, then the
quickest, then the oldest); a question without options offers Yes, Done or Looks good, as the card does; the full list is where several start; while one shows at a
time, all of them take the room of the tallest, so the arrows stay under the pointer; after the last answer the focus goes to Send if the picks need a manual send.

## How it works

- `openQuestions.ts` is the only reader. It asks `GET <endpoint>/reader/needs-you` every 3 seconds while any window, pop-out or Space
  window is visible or voice is running, even with every window hidden, with the endpoint and token that [Home](home-reader.md) saved. Each round also ends
  the snoozes that are over, whether or not Switchboard answers. Unchanged lists keep their identity.
- Switchboard keeps a snoozed question in the list with `snoozedUntil`. Only a future time counts. `allByThread` keeps these questions
  for the thread itself and suppresses reply text. `byThread` has only what needs an answer now.
- **Snooze and Wake wait for confirmation** (dec_mwxrwb4begnf, agent decision, `tkstang/needs-you-snooze`). They post
  `snoozed` with `until`, or `open`, for the revision shown. A retry could undo a later choice on another device, so neither
  goes into storage. The shared [Last preset](snooze-last.md) still remembers the custom time alone.
  Meanwhile **Send** waits when that question has a pick, on the phone too, so an answer can't overtake the snooze.
  Until the answer the question stays in place. Then the change goes into the list this window holds, and a list asked for
  before that is read again. Any closed status in the answer closes the question here. Other windows see it on their next read.
  On failure a toast explains and the reader looks again. A 400 for a time still ahead means an older Switchboard, and the toast says so.
- Only closes retry, including after `409 answer-uncertain`. Each pending close has a `localStorage` entry per question, `tkstang:needs-you:closing:v1:<reader> <id>`, read afresh for each change.
  One shared list would let a window write back what another had just taken out, such as an Undo. An entry's key names the address it was read
  at, so no other Switchboard hears of it. The entry itself names the act that made it, so a late answer can't touch a newer one.
- A window keeps a question that is over out of sight until it has read the list again itself. Another window can have a newer list and
  clear the entry first.
- `markThread` makes the same choice for Voice's `get_attention` and every list. `markOpenQuestions` puts the questions on the client's thread shell, as `markReplyAsk` does for the text lines
  ([reply-asks.md](reply-asks.md)), so the sidebar, the Inbox, the switcher and Home need no rules of their own.
- `ChatComposer` takes the panel as `topPanel` and puts it in its banner dock, above T3's own question. `ComposerBanner` gives it its surface in every theme. While T3's question is open below it, the panel
  scrolls within a smaller height, so that the buttons of both stay in the window.
- The one that shows is held by its ID from the first moment. Were it always the first without an answer, one letter of an answer would replace it. A pick's
  timer checks again that the same question still shows with a pick.
- `createListedNeedsAtom` shares one read of the newest closing needs between the panel and the [reply card](needs-card.md).
  `readListedNeeds` in `packages/tscode-shared` reads leading v2 thread links before the card sorts the items.
  A link later in the request is only a mention. The answer stays with the thread that wrote it.
  `QuestionSourcesObserver` shares one snapshot with the panel, card, lists and voice. It follows the existing Metas index without polling. Until the first read, nesting and crews work alone. A failed refresh keeps the last index.
  `questionMetas` follows all open parents with a visited set, independently of the Metas view's single display parent. Question updates reuse that index.
  `relatedQuestionThreads` checks the live relationships, including for [Blocked](reply-asks.md) reports saved before a move. Resolve the written ID before trying the decoded one. A percent escape can be part of the ID.
- Home's Inbox shows the same panel as a card of its own (`detached`) and hears when nothing is left
  (`onAllAnswered`). [home-inbox.md](home-inbox.md#open-questions) has what is different there.
- `QuestionItem.tsx` has the parts of one question, which `NeedsYouPanel.tsx` puts together for both views. `WriteInField` and T3's `OptionRadio` are shared with
  the card and with T3's question.
- `answers.ts` holds the picks outside React, so closing a pane mid-send loses nothing.
- `deletedThreads.ts` in client-runtime keeps which threads a server said were deleted since the page loaded.
- Parsing, order, the message and the marks are in `packages/tscode-shared/src/mobileSpaces/openQuestions.logic.ts`, for the phone too.

## Known gaps

- If the report is older than the loaded history, the panel finds it only when you scroll back far enough to load it.
- An answer by voice goes out as a message and doesn't close the question. Its agent does that when it reads the answer.
- A question doesn't wake a snoozed thread, and an older settled thread that isn't loaded can't list. The lead's line does show the
  question, under "A thread that isn't loaded".
- A thread deleted while TS Code was closed can keep its questions, when the server no longer tells.
- When a delegated thread stands between a lead and the thread that asks, and isn't loaded, the lead doesn't show the question.
- Which assistant an answer came through isn't shown.

## Updating T3

Upstream files it edits: `ChatView.tsx` (the panel), `AppRoot.tsx` (starts the reader and shares relationships), `Sidebar.tsx`, `useThreadActions.ts`
(settling), `SidebarThreadRow.tsx` (the shared snooze menu), and `models.ts`, `threadList.ts` and `environmentShells.ts` (deletions) in client-runtime. After an update, run `needsYouPanel.browser.test.tsx` and `answers.test.ts`, which has what several windows and late answers can
do. Both answer from a stand-in for Switchboard. Never test sending against the real one: it holds real questions.

## Ports

On iPhone, the panel takes the [needs card](needs-card.md)’s place even when folded. They share the answer rows
in `apps/mobile/src/features/needs-you/QuestionBody.tsx`. The [Inbox pass](swipe-answers.md) shares those picks and uses the same sender.

On both devices, `newestWithNeeds` selects the newest finished reply with closing needs for the panel and card.
An ordinary reply leaves the report in place. **Needs you: nothing** clears it. On iPhone, the panel reads the isolated
timeline and the reply card reads the links once from its own row. Neither opens the listed chats. The link above a
question keeps the asking thread’s name in view and names it for VoiceOver. If the phone lacks the thread’s shell,
**Open this thread to answer** replaces the choices.

### Where the phone differs from the Mac

- **Leading links still bring in any listed thread on the phone** (dec_f6laq2mqfjoa and dec_pietkxxvnlr2).

- **The last pick sends immediately for the thread that asked** (Thomas, 2026-12-29). Only that thread’s
  open questions count. Picks in other threads stay put, even when their questions are visible in the same panel.
  **Send** still includes partial and written answers across threads, including folded picks.
  The phone checks the list once and sends in parallel. Only the answers on their way are locked. A warning
  names its thread unless a question from that thread is in view.
  The pick comes through the panel’s tap handler. The Inbox can show that pick but can’t send it on the panel’s behalf.
- **The last pick checks the list even after a failed poll.** If another question arrives in that thread,
  the panel keeps the earlier picks together and waits for the new answer. The Inbox leaves them alone.
  If the read fails, a question changes, closes or is snoozed, or that thread is saving a snooze, the panel
  explains why it needs **Send**. The warning follows the affected revisions through Dismiss, Snooze and Undo
  until an explicit send starts.
- **Leaving the app lets a send finish.** On return, a waiting send can use the new foreground read.
  Both the last pick and **Send** recover from a dropped socket with the same message ID. The Inbox and
  **Send again** leave that retry to the user. Each attempt checks that the questions are still open.

- **An unconfirmed message stays separate.** Send leaves its picks out of the count and the next message.
  After checking the thread, **Send again** repeats the original group in order with the same ID.
  When a member changes or leaves the open list, the phone drops the group’s picks together and warns
  the user to check the thread before answering the others afresh. Pending permission, interaction mode
  or model changes must go through the thread’s message box.
- **Open at first** (Thomas, 2026-12-28, replacing D7 on the phone). **Settings › Needs you** can start it folded.
  The phone remembers a choice made in a thread over that default. Unlisted threads under a lead start folded,
  even when they’re all it has. A new panel waits for the message box to lose focus unless opened by hand.

- **Always one question at a time** (dec_5mmbw6tttxbl), joined to the top of the message box (dec_xwfosgnisjns). The arrows and Send are in
  the last line, which stays where it is while questions of different heights come and go. When the main list arrives,
  its first unanswered question takes the place of a nested one. An unexpected change of question or revision
  blocks picks for half a second. The arrows and the step after a pick skip that wait.
- **Snooze** uses the clock beside the question and the asking thread’s native menu, including **Custom…**.
  Only the asking thread shows the quiet line. **Wake** brings one question straight back. When several are snoozed,
  the line shows the earliest return and **Wake…** lets you choose by question and time.
  The phone keeps unsent picks in memory for the same revision. Send leaves them out until the question wakes.
  The phone keeps no saved list of snoozes. If the app restarts while Switchboard is unreachable, a snoozed question’s
  thread can show up in **Needs you** again from its reply text until Switchboard answers.
  Once the list has loaded, the five-second foreground check ends snoozes even while Switchboard is offline.
- **A tap on "In your own words" never takes back what was typed.** The whole row is a target, so that would happen by accident. Deleting the words does it.
- **One reader, no windows.** `openQuestions.ts` asks every 5 seconds while the app is in front. What is closed waits in one file, written at
  once, so an answer sent just before the app is killed still closes its question. Expo removes the old file before it moves the new one there, so the
  reader falls back to the new one. A send that the app didn't outlive gives its question back.
- **Its own address and token,** in **Settings › Needs you**, in the keychain of that phone only, over HTTPS. Redirects are refused.
  If Switchboard refuses the token, the phone clears the list and keeps checking. The warning stays and
  pending closures wait until a read succeeds.
- **The same message ID as the Mac** for the same answers, so both devices sending at once make one message.
- **Under a lead it knows only delegated threads and subagents.** Which threads a thread launched, and what was nested by hand, isn't on the
  phone.
- **It never dismisses the questions of archived or deleted threads.** A Mac does.
- **It folds while an approval waits**, and leaves room for the keyboard. Both would not fit on a phone.
- **Voice** names an open question also while its thread works on, on the phone from build 22.
- With **Blocked** off in the Inbox's filters, open questions still list: they are asked, not guessed.

## Key files

Under `apps/web/src/needsYou/`: `openQuestions.ts`, `closings.ts`, `answers.ts`, `NeedsYouPanel.tsx`, `leadQuestions.ts`, `goneThreads.ts`,
`confirmSettle.ts` and `panelFolds.ts`.
