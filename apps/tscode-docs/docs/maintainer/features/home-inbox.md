---
title: "Home Inbox"
description: "Home's tabs: a chosen thread's report, threads to act on, pull requests and automations."
---

# Home Inbox

Code is marked `tkstang/home-inbox`. It turns Home (see [home.md](home.md)) into several pages. The first,
Overview, shows one picked thread's latest reply. The Inbox lists threads beside a preview you can act from.
Decisions live in the `custom-t3` Meta; read them with `metas orient custom-t3 --part decisions`.

**Why.** On 2026-12-19 (UTC) Thomas picked the list with a preview because it is what the Switchboard
desktop app was for the most part. They still found the older panels useful, so Home got pages of its
own instead of losing them. Later that day they asked for Overview: their chief-of-staff captain's
last message is a bird's-eye view, and it should be the first thing they see when the app opens.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `custom-t3` with `replaces` and
> update this page in the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                   | Decision                                                       |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Home has tabs in its header: **Overview** (`/home`), **Inbox** (`/home/inbox`), **Pull requests** (`/home/pull-requests`) and **Automations** (`/home/automations`), each its own URL so Back works. The last three show a count when something needs attention: the Inbox's Needs you rows, failing or blocked pull requests, failed or blocked task runs.                                                | dec_mv3sqvpkwkof, dec_kya3uj5brwbg                             |
| `[` and `]` step between the pages. Open on start and the shortcut hints are in Home's options button, which replaced the ⋯ menu ([home-reader.md](home-reader.md)).                                                                                                                                                                                                                                       | agent call                                                     |
| The panels became pages, not removed: Pull requests is the old Open pull requests panel, Automations the old scheduled-task runs panel.                                                                                                                                                                                                                                                                    | dec_zmqcms3or2n3                                               |
| Home's Pull requests page stays beside T3's own: it lists only the pull requests your threads link, most urgent first. It has no filters or sorting. Thomas's complaint was that T3's page listed upstream's pull requests, so that page now lists the fork's (a setting on the project's checkout, not code here).                                                                                        | dec_77u3uyfq2a73, dec_tuggnelfpd2p                             |
| **Overview** shows the latest reply of one thread Thomas picks, their chief-of-staff captain. The choice is per device. The scheduled briefing left Home, one-line strip included (dec_bg6stipzkji4), since the captain covers it; its schedules are left alone. Answering the report from Overview is [overview-send.md](overview-send.md).                                                               | dec_kya3uj5brwbg                                               |
| Any thread's right-click menu offers **Show on Home Overview** (**Remove from Home Overview** on the chosen one). Overview's **Change** menu and empty page list pinned threads on every Mac, whatever the sidebar's Filters hide. The first picker sat in the ⋯ menu and listed only what the Filters let through; Thomas couldn't find it, and their captain wasn't in it.                               | dec_f6kcf7yvjlqy                                               |
| Overview shows the last assistant reply of the latest **completed** run, so a mid-run note or a failed or interrupted run never replaces the report; "Updating…" shows while a run works and "Waiting for you" while it waits on an answer. It reads a bounded window of the thread without subscribing or marking it read, and keeps the last reply in memory if a long run pushes it out of that window. | agent call                                                     |
| When a stop hook makes the agent go on after its report, Overview shows the report and what came after. A message sent mid-run starts over, as a new run would. T3 marks the earlier message `final_answer` on its turn item, so the request asks for those too. Before, one added line replaced the captain's whole report. Captains share the reply.                                                     | Thomas, 2026-12-23 (bug report); agent call                    |
| The Inbox lists **Needs you** (questions, approvals, [Blocked](reply-asks.md) threads, guest requests, failures, usage limits), **Ready for you** (unread results), **Working** and **Snoozed**. Working and Snoozed start folded; a filter opens every section. A thread lists once.                                                                                                                      | dec_zmqcms3or2n3 for the inbox; the sections are an agent call |
| The rows follow the sidebar's Filters, in every Space. A thread waiting on you always lists.                                                                                                                                                                                                                                                                                                               | dec_qu453jktf3jz, dec_qaklr4zcd3ht                             |
| Selecting a row shows its latest assistant reply and its open question or approval, answered in place. A digit picks an option and Enter sends; a click on Answer sends at once. There is no send delay: Thomas saw no reason to wait, and picking before sending guards against a wrong key. A draft whose question closes in T3 stays on screen as "Question closed in T3 · your draft wasn't sent".     | dec_mv3sqvpkwkof                                               |
| The preview's action bar opens the thread (⏎), snoozes or wakes it (Z), settles or reopens it (the Settle keybinding, ⇧⌘S by default) and pins or unpins it (the Pin keybinding).                                                                                                                                                                                                                          | agent call                                                     |
| Overview, Pull requests and Automations are up to 72rem wide, and a long reply in the preview uses all the height there is before it scrolls. Narrow and cut-off text on a large window bothered Thomas.                                                                                                                                                                                                   | Thomas, 2026-12-22                                             |
| Status colors are the sidebar's: a question or Blocked is indigo, an approval or usage limit amber, a guest request in the guest color, a failure red, an unread result green, running work blue and work that waits gray. The Inbox tab's count is indigo once anything asks a question, amber otherwise, as on the Captains hat. The question card, which the sidebar shares, is indigo too.             | dec_wmrp3fb5rna7, dec_xqezbnh3wijx                             |
| Keys: ↑/↓ or j/k move, / focuses the filter, Esc clears it. Home's keys yield to text fields, the terminal, a preview, dialogs, menus and keybinding capture.                                                                                                                                                                                                                                              | agent call                                                     |

## Overview and captains

A captain is a thread that coordinates other threads. Overview and the hat in the sidebar's footer
([captains-list.md](captains-list.md)) both show captains' latest finished replies, from the same
request, but pick them differently:

- **Overview** shows one thread, picked by hand on each device. Thomas chose picking over matching the
  title (2026-12-19), so any thread works, with or without `[Capt]` in its title.
- **The hat** lists every thread whose title starts with `[Capt]`, from every Space and machine. Picking
  a thread for Overview doesn't add it there, and renaming a captain doesn't change Overview.

Use Overview to read one report in full and answer it, and the hat to see which captain needs you.

## How it works

`HomePage.tsx` is the `/home` layout: it computes Home's data once (`useHomeData`), shares it
through `useHome()`, and renders the tabs and an `<Outlet />`. `HomeOverview.tsx` is the index page, its request is in `latestThreadReply.ts` (shared with [Captains](captains-list.md)), and `HomeOverviewMenu.tsx` its Change menu and the sidebar thread menu's item. `HomeInbox.tsx` is
the `/home/inbox` page; `homeInbox.logic.ts` holds the sections, filter and selection, which is derived in render
from the last selected key and index, so a row that leaves keeps its place. The Inbox's view
state (selection, folds, filter) is a module store, so switching pages keeps it.
`HomeInboxPreview.tsx` subscribes only the selected thread. `RequestCards.tsx` answers through
`respondToUserInput` and `respondToApproval`, keeps drafts in memory keyed by request, and is shared
with the sidebar ([sidebar-answer.md](sidebar-answer.md)).

## Known gaps

- A Blocked thread has no card, and the preview has no message box. Open the thread to answer it.
- Drafts live in memory only; a reload drops them.
- The preview shows the first pending question or approval of a thread, not every one.
- Overview's Change menu lists pinned threads only (plus the current choice); any other thread is chosen from its right-click menu.

## Key files

- `apps/web/src/components/home/HomePage.tsx`, `HomeOverview.tsx`, `HomeOverviewMenu.tsx`,
  `latestThreadReply.ts`, `homePreferences.ts` (the Overview choice),
  `HomeInbox.tsx`, `HomeInboxPreview.tsx`, `RequestCards.tsx`, `homeInbox.logic.ts` (tests in
  `homeInbox.logic.test.ts`), `homeKeys.ts`; `latestReply` in `homePage.logic.ts`.
- `apps/web/src/components/Sidebar.tsx`: the thread menu's Show on Home Overview item (`threadOverviewActions`).
- Routes: `_chat.home.tsx` (layout), `_chat.home.index.tsx` (Overview), `_chat.home.inbox.tsx`,
  `_chat.home.pull-requests.tsx`, `_chat.home.automations.tsx`. Regenerate `routeTree.gen.ts` rather than hand-merge.

Storage: the Overview thread is `localStorage["tkstang:home:overview-thread"]`
(`{environmentId, threadId}`), per device.
