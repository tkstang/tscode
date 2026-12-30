---
title: "Home Inbox"
description: "Home's tabs: a chosen thread's report, threads to act on, pull requests and automations."
---

# Home Inbox

Code is marked `tkstang/home-inbox`. It turns Home (see [home.md](home.md)) into several pages. The first,
Overview, shows one picked thread's latest reply. The Inbox is a list to work through beside a reader you can act from.
Decisions live in the `tscode` Meta; read them with `metas orient tscode --part decisions`.

**Why.** On 2026-12-19 (UTC) Thomas picked the list with a preview because it is what the Switchboard
desktop app was for the most part. They still found the older panels useful, so Home got pages of its
own instead of losing them. Later that day they asked for Overview: their chief-of-staff captain's
last message is a bird's-eye view, and it should be the first thing they see when the app opens.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `tscode` with `replaces` and
> update this page in the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Decision                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Home has tabs in its header: **Catch up** (`/home`; Overview until December 25, and still in the code and on these pages), **Inbox** (`/home/inbox`), **Pull requests** (`/home/pull-requests`) and **Automations** (`/home/automations`), each its own URL so Back works. The last three show a count when something needs attention: the Inbox's waiting and stopped rows, pull requests that [need you](home-pull-requests.md), active automations with a problem. | dec_mv3sqvpkwkof, dec_kya3uj5brwbg, dec_bqdvve2mvwji in `t3-home-design` |
| `[` and `]` step between the pages. Open on start and the shortcut hints are in Home's options button, which replaced the ⋯ menu ([home-reader.md](home-reader.md)).                                                                                                                                                                                                                                                                                            | agent call                                                               |
| The panels became pages, not removed: Pull requests is the old Open pull requests panel, [Automations](automations-page.md) keeps the old scheduled-task runs panel under Runs.                                                                                                                                                                                                                                                                                                                         | dec_zmqcms3or2n3                                                         |
| Home's Pull requests page stays beside T3's own: it lists only the pull requests your threads link, [in groups](home-pull-requests.md), most urgent first. It has [a filter](home-pull-requests.md#filter) but no sorting. Thomas's complaint was that T3's page listed upstream's pull requests, so that page now lists the fork's (a setting on the project's checkout, not code here).                                                                       | dec_77u3uyfq2a73, dec_tuggnelfpd2p                                       |
| **Overview** shows the latest reply of one thread Thomas picks, their chief-of-staff captain. The choice is per device. The scheduled briefing left Home, one-line strip included (dec_bg6stipzkji4), since the captain covers it; its schedules are left alone. Answering the report from Overview is [overview-send.md](overview-send.md).                                                                                                                    | dec_kya3uj5brwbg                                                         |
| Any thread's right-click menu offers **Show in Catch up** (**Remove from Catch up** on the chosen one). Overview's **Change** menu and empty page list pinned threads on every Mac, whatever the sidebar's Filters hide. The first picker sat in the ⋯ menu and listed only what the Filters let through; Thomas couldn't find it, and their captain wasn't in it.                                                                                              | dec_f6kcf7yvjlqy                                                         |
| Overview shows the last assistant reply of the latest **completed** run, so a mid-run note or a failed or interrupted run never replaces the report; "Updating…" shows while a run works and "Waiting for you" while it waits on an answer. It reads a bounded window of the thread without subscribing or marking it read, and keeps the last reply in memory if a long run pushes it out of that window.                                                      | agent call                                                               |
| When a stop hook makes the agent go on after its report, Overview shows the report and what came after. A message sent mid-run starts over, as a new run would. T3 marks the earlier message `final_answer` on its turn item, so the request asks for those too. Before, one added line replaced the captain's whole report. Captains share the reply.                                                                                                          | Thomas, 2026-12-23 (bug report); agent call                              |
| The rows follow the sidebar's Filters, in every Space. A thread waiting on you always lists.                                                                                                                                                                                                                                                                                                                                                                    | dec_qu453jktf3jz, dec_qaklr4zcd3ht                                       |
| Overview, Pull requests and Automations → Runs are up to 72rem wide, and a long reply in the preview uses all the height there is before it scrolls. Narrow and cut-off text on a large window bothered Thomas.                                                                                                                                                                                                                                                        | Thomas, 2026-12-22                                                       |
| Status colors are the sidebar's: a question or Blocked is indigo, an approval or usage limit amber, a guest request in the guest color, a failure red, an unread result green, running work blue and work that waits gray. The Inbox tab's count is indigo once anything asks a question, amber otherwise, as on the Captains hat. Rows and the bar use the sidebar's marks, not dots. The question card, which the sidebar shares, is indigo too.              | dec_wmrp3fb5rna7, dec_xqezbnh3wijx                                       |

## The Inbox: a list to work through

Code is marked `tkstang/inbox-list`. On 2026-12-25 Thomas said to build the sure parts of the list
design's Inbox page, and to keep Overview as it was (dec_cksv3so2x5iv). The page's decision
column follows dec_jj2iyu2z7a2p. A board may come later as an option, so what could be listed
(`homeInbox.logic.ts`) knows nothing about layout (dec_3dskkyaxreoy).

**One rule explains most of it: nothing moves unless Thomas moves it.** The list is a snapshot. T3 decides
whether a row is still open, never where it is.

- **Order.** Questions and approvals first, the longest wait first. Then guest requests, manual steps and
  Blocked with [the quickest need first](home-recaps.md#one-kind-of-need-and-the-order), other apps that wait, stopped runs, and results with the newest first. Results over a week old
  share one folded row, which opens when J or a finished row reaches it. The guest requests' and other
  apps' places are agent calls.
- **Rows** show title, project, machine and age, and never a question card's or command's text
  (dec_kvb6p7wwyp23). Results and Blocked threads also get [a line of text](home-recaps.md#rows). Statuses that share a mark are spelled out: Manual step, Blocked, Interrupted, Limited.
- **A finished row stays** and says what happened: Answered, Approved, Kept, Settled, Message sent. The
  reader goes to the next open row, then back to what was skipped. A row finished somewhere else keeps the
  reader. On the next visit finished rows fold into **Done this pass**. **More** has the choice to keep them
  unfolded.
- **New work waits** behind an "N new" button. "3 here" and "2 new" add up to what T3 has. Taking it in
  puts it at its place in the order and selects the first. A newer question on a listed thread is new
  work too, and its old row offers to show it. The list re-sorts by itself only while machines answer for the
  first time and Thomas hasn't used it yet.
- **No key reaches something newer than what is shown.** A row's `id` names its request or run. Cards are
  tied to one request, as in the sidebar's popover. Keep, Settle, Snooze, Pin and replies check the thread
  again right before they act. Settle also names the run shown, and T3 refuses it if a newer one came up that
  this window hasn't heard of. T3 compares with the newest run of all, while its list passes over idle
  compactions, held messages and cancelled ones, so `runToSettle` names the newest of those.
- **Why a run stopped** sits above the last reply, or "No reason reported". Both belong to the row's own run. For an interrupted run it is
  headed "Last error reported", because T3 keeps a session's last error and it can be older. An interrupted run
  lists only when unseen and when nobody asked for the stop (`latestRunStopRequested`). There is no Retry.
- **Replies.** Blocked threads and unread results have a reply box (dec_udiatiaqqcwh), and so do stopped runs, as in
  the design. It sends an ordinary message. Drafts belong to one row, not to Overview's store, which
  remembers another recipient. Once newer work replaces that row, the thread's rows show the text as
  "Your unsent reply", to copy or discard. **Not blocked on me** clears a wrong guess, and **Blocked on me** brings it back.
- **Quiet scheduled checks.** When T3 supplies `lastResultAt`, Inbox and Kept show that earlier report and
  its date. Actions still check the latest run. If history lacks a unique match, open the thread to find the
  report. Older servers without that timestamp cannot identify it.
- **Keep** marks a result read and turns off T3's automatic settling for that thread, since T3 settles quiet
  threads after 7 days by default. Undo, Mark unread and Settle in the Inbox put that setting back, but only
  if Keep changed it. Undo after Settle brings the Keep back. Newer T3 servers forget the date of a report
  that a silent check followed when its thread settles, so Undo can't bring that one back. The record that
  Keep changed it stays until T3 has confirmed turning it on again, so a failure can be tried again. A result
  that turns out to be Blocked opens again even after a Keep.
- **Working, Snoozed and Kept** are folded under the list, and the bar opens them. Kept lists read, open
  results. A result of a thread another agent started lists there only if it was kept by hand. An opened
  section holds still too, and offers what came in since.
- **Nothing needs you** shows only when every machine has answered, and Switchboard too when it is set up and shown, with up to three working threads and the
  next timed wake.
- **Keys.** J K and arrows move between open rows. 1–9 and ⏎ answer, ⏎ opens the thread, Z snoozes or wakes,
  / filters, Esc clears the filter or leaves a text field. E switches a result between read and unread, S
  settles results, stopped and Blocked threads, A goes to the open questions, and R goes to the reply box or note. ⇧⌘S and ⇧⌘P work on every row, as
  before. None of them, ⇧⌘S and ⇧⌘P included, act
  while typing in a text field. A held ⏎ counts once. Approve and Decline have no key beyond Tab and ⏎. A digit picks and Enter sends, with no
  send delay (dec_mv3sqvpkwkof).

### Open questions

Code is marked `tkstang/home-needs-you`. On 2026-12-29 Thomas wrote that the Inbox had "no way to answer the blockers": it
listed a thread for its open [needs_you question](needs-you-panel.md) but offered only the reply box. TS Code asked for the
panel, the half of the height and the split of the keys; the rest are agent calls.

- **The thread's own panel sits above the reply box,** with everything it has there: picks, own words, Explain, Snooze and
  Dismiss, and for a captain or a lead what they see in their thread. It shows on every kind of row, since a result can be a
  lead's. Picks and folds are shared with the thread. It takes at most about half the height of the reader and scrolls inside.
- **The row stays the same one while any question it was listed for is open.** Answering, snoozing, rewording or adding one
  changes nothing in the list. Without that, each answer would turn the row into new work. A question that comes after the last
  one was answered is new work, as before. So the row knows its questions by ID, without their revision.
- **After the last answer the reader goes on,** as after a reply, and the row says Answered. It waits while the panel still
  shows questions of other threads, except folded ones. Dismissing, snoozing or an answer given elsewhere never moves it,
  unless a [kind](home-recaps.md#one-kind-of-need-and-the-order) is chosen that the thread no longer needs: then it goes on, as that filter always does.
- **A question asked after those were closed waits for its own row.** The old row shows "This thread has newer work", since an
  answer there would finish the wrong one.
- **An ordinary reply doesn't finish the row for good.** The reader goes on, but a message closes no question, so the row
  lists on until its agent does.
- **Keys.** While the focus is in the panel, none of the Inbox's keys act except those of a [card](home-cards.md): a Z or S meant for nothing would snooze or settle
  the thread. Enter and Space work its buttons, Escape goes back to the reader, and in the field for own words Escape first
  closes that. Everywhere else the keys are the Inbox's. **A** goes to the first answer, R still to the reply box.
- A thread still at work shows the last thing its agent wrote, since the question can come before a reply.

## Overview and captains

A captain is a thread that coordinates other threads. Overview and the hat in the sidebar's footer
([captains-list.md](captains-list.md)) both show captains' latest finished replies, from the same
request, but pick them differently:

- **Overview** shows one thread, picked by hand on each device. Thomas chose picking over matching the
  title (2026-12-19), so any thread works, with or without `[Capt]` in its title.
- **The hat** lists [captains](captains-list.md) named by Switchboard or their titles, from every Space and machine. Picking
  a thread for Overview doesn't add it there, and renaming a captain doesn't change Overview.

Use Overview to read one report in full and answer it, and the hat to see which captain needs you.

## How it works

`HomePage.tsx` is the `/home` layout: it computes Home's data once (`useHomeData`), shares it
through `useHome()`, and renders the tabs and an `<Outlet />`. `HomeOverview.tsx` is the index page, its request is in `latestThreadReply.ts` (shared with [Captains](captains-list.md)), and `HomeOverviewMenu.tsx` its Change menu and the sidebar thread menu's item. `HomeInbox.tsx` is
the `/home/inbox` page. `homeInbox.logic.ts` derives what could be listed now, `homeInboxPass.logic.ts` holds the
list against it, and `homeInboxPass.ts` keeps that pass for the window, so it ends on reload. A pass also ends when
its last row is finished and new work is taken in. `HomeInboxPreview.tsx` subscribes only the selected thread, and
the page loads one more ahead, never the list. As [cards](home-cards.md) it loads one on each side. `RequestCards.tsx` answers through
`respondToUserInput` and `respondToApproval`, keeps drafts in memory keyed by request, and is shared
with the sidebar ([sidebar-answer.md](sidebar-answer.md)).

## Known gaps

- Drafts and the pass live in memory only; a reload drops them.
- Marking a kept thread unread outside the Inbox leaves its automatic settling off. The thread menu's
  **Auto-settle behavior** turns it on again. After settling one outside the Inbox, or while its machine was away,
  the Inbox puts the setting back the next time it opens or the machine connects.
- A settle names the run on screen. Before the thread has loaded, or offline without it, the Inbox can't tell that
  T3 only compacted it since, so T3 may refuse; the thread then lists again.
- "Kept by hand" and "Not blocked on me" are remembered per device.
- A request without an ID of its own, such as a subagent's, a secret card or a guest's message, opens the thread.
- Overview's Change menu lists pinned threads only (plus the current choice); any other thread is chosen from its right-click menu.

## Key files

- `apps/web/src/components/home/HomePage.tsx`, `HomeOverview.tsx`, `HomeOverviewMenu.tsx`,
  `latestThreadReply.ts`, `homePreferences.ts` (the Overview choice),
  `RequestCards.tsx`, `useBoundRequest.ts`, `homeKeys.ts`; `latestReply` in `homePage.logic.ts`.
- The Inbox, beside them: `homeInbox.logic.ts`, `homeInboxPass.logic.ts` and `homeInboxPass.ts` (the list),
  `HomeInbox.tsx`, `HomeInboxBar.tsx`, `HomeInboxList.tsx`, `HomeInboxPreview.tsx`, `HomeInboxActions.tsx`,
  `HomeInboxEmpty.tsx` and `homeInboxStatus.tsx` (the page), `homeKept.ts` (Keep), `homeReplyDraft.ts` and
  `HomeReplyBox.tsx` (replies). Tests: `homeInbox.logic.test.ts`, `homeInboxPass.logic.test.ts`,
  `homeReplyDraft.test.ts` and `HomeInbox.browser.test.tsx`.
- `apps/web/src/components/Sidebar.tsx`: the thread menu's Show in Catch up item (`threadOverviewActions`).
- Routes: `_chat.home.tsx` (layout), `_chat.home.index.tsx` (Overview), `_chat.home.inbox.tsx`,
  `_chat.home.pull-requests.tsx`, `_chat.home.automations.tsx`. Regenerate `routeTree.gen.ts` rather than hand-merge.

Storage: the Overview thread is `localStorage["tkstang:home:overview-thread"]`
(`{environmentId, threadId}`), finished rows left unfolded `localStorage["tkstang:home:done-unfolded"]` (`"true"` or
absent), and threads kept by hand `localStorage["tkstang:home:kept"]` (thread key to `{off}`, true when Keep turned
automatic settling off), all per device.
