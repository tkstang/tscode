# Home Inbox

Branch `tkstang/home-inbox-<nightly>`, stacked on `tkstang/every-space-<nightly>`. Code is
marked `tkstang/home-inbox`. It turns Home (see [home.md](home.md)) into a multi-page area whose
first page, Overview, shows one picked thread's latest reply and whose Inbox has a preview you can act from, after the Switchboard desktop app, built
from T3 parts. Decisions live in the `custom-t3` Meta; read them with
`metas orient custom-t3 --part decisions`.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When he agrees, record the new decision in `custom-t3` with `replaces` and
> update this page in the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Decision                           |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| Home has tabs in its header: **Overview** (`/home`), **Inbox** (`/home/inbox`), **Pull requests** (`/home/pull-requests`) and **Automations** (`/home/automations`), each its own URL so Back works. A tab shows a count when something needs attention: questions and approvals, failing or blocked pull requests, failed or blocked task runs.                                                                                                                                                                            | dec_mv3sqvpkwkof, dec_kya3uj5brwbg |
| `[` and `]` step between the pages. Open on start and the shortcuts moved into the header's ⋯ menu, which `tkstang/home-reader` turned into an options button ([home-reader.md](home-reader.md)).                                                                                                                                                                                                                                                                                                                           | none recorded                      |
| The panels became pages, not removed: Pull requests is the old Open pull requests panel, Automations the old scheduled-task runs panel.                                                                                                                                                                                                                                                                                                                                                                                     | dec_zmqcms3or2n3                   |
| **Overview** shows the latest reply of one thread Thomas picks, his chief-of-staff captain, as Home's bird's-eye view. Any thread's right-click menu offers Show on Home Overview (Remove from Home Overview on the chosen one), and Overview's **Change** menu and empty page list pinned threads on every Mac, whatever the sidebar's Filters hide; the choice is per device. The scheduled briefing left Home; its schedules are left alone. Answering the report from Overview is [overview-send.md](overview-send.md). | dec_kya3uj5brwbg, dec_f6kcf7yvjlqy |
| Overview shows the last assistant reply of the latest **completed** run, so a mid-run note or a failed or interrupted run never replaces the report; "Updating…" shows while a run works. It reads a bounded window of the thread without subscribing or marking it read, and keeps the last reply in memory if a long run pushes it out of that window.                                                                                                                                                                    | none recorded                      |
| The Inbox lists **Needs you** (questions, approvals, guest requests, failures, usage limits), **Ready for you** (unread results), **Working** and **Snoozed**. Working and Snoozed start folded; a filter opens every section. A thread lists once. The rows follow the sidebar's Filters, as Home always has.                                                                                                                                                                                                              | dec_zmqcms3or2n3                   |
| Selecting a row shows its latest assistant reply and its open question or approval, answered in place. A digit picks an option and Enter sends; a click on Answer sends at once; there is no send delay. A draft whose question closes in T3 stays on screen as "Question closed in T3 · your draft wasn't sent".                                                                                                                                                                                                           | dec_mv3sqvpkwkof                   |
| The preview's action bar opens the thread (⏎), snoozes or wakes it (Z), settles or reopens it (the Settle keybinding, ⇧⌘S by default) and pins or unpins it (the Pin keybinding).                                                                                                                                                                                                                                                                                                                                           | none recorded                      |
| Keys: ↑/↓ or j/k move, / focuses the filter, Esc clears it. Home's keys yield to text fields, the terminal, a preview, dialogs, menus and keybinding capture.                                                                                                                                                                                                                                                                                                                                                               | none recorded                      |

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

- Drafts live in memory only; a reload drops them.
- The preview shows the first pending question or approval of a thread, not every one.
- Overview's Change menu lists pinned threads only (plus the current choice); any other thread is chosen from its right-click menu.

## Key files

- `apps/web/src/components/home/HomePage.tsx`, `HomeOverview.tsx`, `HomeOverviewMenu.tsx`,
  `HomeInbox.tsx`, `HomeInboxPreview.tsx`, `RequestCards.tsx`, `homeInbox.logic.ts` (tests in
  `homeInbox.logic.test.ts`), `homeKeys.ts`; `latestReply` in `homePage.logic.ts`.
- `apps/web/src/components/Sidebar.tsx`: the thread menu's Show on Home Overview item (`threadOverviewActions`).
- Routes: `_chat.home.tsx` (layout), `_chat.home.index.tsx` (Overview), `_chat.home.inbox.tsx`,
  `_chat.home.pull-requests.tsx`, `_chat.home.automations.tsx`. Regenerate `routeTree.gen.ts` rather than hand-merge.

Storage: the Overview thread is `localStorage["tkstang:home:overview-thread"]`
(`{environmentId, threadId}`), per device.
