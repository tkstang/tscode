# Home Inbox

Branch `tkstang/home-inbox-<nightly>`, stacked on `tkstang/every-space-<nightly>`. Code is
marked `tkstang/home-inbox`. It turns Home (see [home.md](home.md)) into a multi-page area whose
main page is an inbox with a preview you can act from, after the Switchboard desktop app, built
from T3 parts. Decisions live in the `custom-t3` Meta; read them with
`metas orient custom-t3 --part decisions`.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When he agrees, record the new decision in `custom-t3` with `replaces` and
> update this page in the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                           | Decision         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------- |
| Home has tabs in its header: **Inbox** (`/home`), **Pull requests** (`/home/pull-requests`) and **Automations** (`/home/automations`), each its own URL so Back works. A tab shows a count when something needs attention: questions and approvals, failing or blocked pull requests, failed or blocked task runs. | dec_mv3sqvpkwkof |
| `[` and `]` step between the pages. Open on start and the shortcuts moved into the header's ⋯ menu.                                                                                                                                                                                                                | none recorded    |
| The panels became pages, not removed: Pull requests is the old Open pull requests panel, Automations the old scheduled-task runs panel.                                                                                                                                                                            | dec_zmqcms3or2n3 |
| The briefing is one line at the top of the Inbox, leading with its Next line; it expands to the full report, and Open thread and Refresh briefing live in the expanded view. With no briefing schedule it shows nothing.                                                                                           | dec_bg6stipzkji4 |
| The Inbox lists **Needs you** (questions, approvals, guest requests, failures, usage limits), **Ready for you** (unread results), **Working** and **Snoozed**. Working and Snoozed start folded; a filter opens every section. A thread lists once. The rows follow the sidebar's Filters, as Home always has.     | dec_zmqcms3or2n3 |
| Selecting a row shows its latest assistant reply and its open question or approval, answered in place. A digit picks an option and Enter sends; a click on Answer sends at once; there is no send delay. A draft whose question closes in T3 stays on screen as "Question closed in T3 · your draft wasn't sent".  | dec_mv3sqvpkwkof |
| The preview's action bar opens the thread (⏎), snoozes or wakes it (Z), settles or reopens it (the Settle keybinding, ⇧⌘S by default) and pins or unpins it (the Pin keybinding).                                                                                                                                  | none recorded    |
| Keys: ↑/↓ or j/k move, / focuses the filter, Esc clears it. Home's keys yield to text fields, the terminal, a preview, dialogs, menus and keybinding capture.                                                                                                                                                      | none recorded    |

## How it works

`HomePage.tsx` is the `/home` layout: it computes Home's data once (`useHomeData`), shares it
through `useHome()`, and renders the tabs and an `<Outlet />`. `HomeInbox.tsx` is the index
page; `homeInbox.logic.ts` holds the sections, filter and selection, which is derived in render
from the last selected key and index, so a row that leaves keeps its place. The Inbox's view
state (selection, folds, filter) is a module store, so switching pages keeps it.
`HomeInboxPreview.tsx` subscribes only the selected thread, answers through
`respondToUserInput` and `respondToApproval`, and keeps drafts in memory keyed by request.

## Known gaps

- Drafts live in memory only; a reload drops them.
- The preview shows the first pending question or approval of a thread, not every one.

## Key files

- `apps/web/src/components/home/HomePage.tsx`, `HomeInbox.tsx`, `HomeInboxPreview.tsx`,
  `homeInbox.logic.ts` (tests in `homeInbox.logic.test.ts`), `homeKeys.ts`.
- Routes: `_chat.home.tsx` (layout), `_chat.home.index.tsx`, `_chat.home.pull-requests.tsx`,
  `_chat.home.automations.tsx`. Regenerate `routeTree.gen.ts` rather than hand-merge.
