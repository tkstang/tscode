# Home

Home is a `/home` area that shows what needs Thomas across every connected machine. Opening it never
starts an agent or a draft thread. Everything is derived in the web client from state it already
holds; there is no server change.

Thomas asked for it on 2026-12-10: a landing page that shows details fed by automations, such as pull
requests that need attention and questions waiting for them, perhaps with Switchboard behind it.

> **Mostly rebuilt since.** This page covers the first build and what is left of it: the rules for what
> Home lists, Open on start and the shortcut. For Home as it looks now, read:
>
> - [home-inbox.md](home-inbox.md): the tabs (Overview, Inbox, Pull requests, Automations) and the
>   Inbox. Waiting for you became the Inbox, and the briefing gave way to Overview.
> - [home-reader.md](home-reader.md): sessions from other apps, and Home's options button.
> - [overview-send.md](overview-send.md): answering from Overview.

Branch `tkstang/home-<nightly>`. Code comments on the upstream edits start with `Custom build:` (the
`SidebarChrome.tsx` edits carry none). Decisions live in the `custom-t3` Meta; read them with
`metas orient custom-t3 --part decisions`.

> **Before changing anything here:** if a change would reverse or weaken a decision
> below, stop and ask Thomas. When they agree, record the new decision in `custom-t3`
> with `replaces` and update this page in the same change.

## Base and upgrade

The branch is cut from the nightly tag itself and depends on no other fork branch. Most of it is new
files under `apps/web/src/components/home/`, so it usually rebases cleanly. The upstream files it
touches, and so the likely conflicts, are:

- `apps/web/src/routes/_chat.index.tsx`: wraps `<IndexDraftLanding />` in
  `<HomeStartupGate>`.
- `apps/web/src/appInit.tsx`: one call to `captureHomeStartupLocation` right after
  `getRouter(...)` in `startAppServices`.
- `apps/web/src/components/sidebar/SidebarChrome.tsx`: the Home footer item and the
  `<HomeShortcut />` mount.
- `apps/web/src/routeTree.gen.ts`: regenerate it rather than hand-merge.

Home's use of the sidebar's Hidden threads rules is on its own branch,
`tkstang/home-hidden-<nightly>`, cut from the combined `tkstang/custom-<nightly>` because it
reads the sidebar-attention filters. On a new nightly, rebase it after `home` and
`sidebar-attention`. Besides fork files (`HomePage.tsx`, `homePage.logic.ts`,
`automationThreads.logic.ts`, `useSidebarInboxThreads.ts`), it edits two upstream files,
marked `custom: … (tkstang/home-hidden)`: `hooks/useSidebarProjectGroups.ts` (unsorted
snapshots split out, plus `sidebarProjectNamesOf` and `useSidebarProjectNamesOf`) and
`Sidebar.tsx` (its filter hook names projects through `sidebarProjectNamesOf`).

Upgrade checks in the combined app:

- Home opens from the house icon in the sidebar footer and from ⌘⇧0 (or the keys chosen in Settings), without
  starting an agent or a draft thread.
- With Open on start ticked, a launch or reload at `/` lands on Home; reaching `/`
  later from another page opens the normal draft. With no projects, the setup screen
  still shows.
- A disconnected machine shows a coverage note on each page instead of "nothing
  here".

## What Home lists

These rules feed the Inbox, Pull requests and Automations pages.

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Why                                                                                                                                  | Decision                             |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| Home is client-only. It reads thread shells the sidebar already subscribes to and each connected environment's live scheduled-task list. No server setting, command or contract changes.                                                                                                                                                                                                                                                                             | Every field it reads is in the official shell and scheduled-task contracts, so it works against the official server (code comments). | agent call                           |
| Home lists only the threads the sidebar's Filters list, across every Space (Home is not Space-scoped): hide rules, explicit hides, and automations while Show automations is off are left out of every page, and the Filters toggles bring them back. A hidden thread waiting on Thomas still lists, as in the sidebar's Needs you; a hidden thread's unread result and its linked pull requests drop out. Home reuses the sidebar's filter logic and project names. | Home should agree with the sidebar about what is hidden. The waiting exception keeps hiding from making Thomas miss something.       | dec_qu453jktf3jz; dec_qaklr4zcd3ht   |
| Waiting threads list approvals, questions and Blocked threads first, then guest requests, failures, usage limits and unread results, oldest wait first in each group. The status is the sidebar row status, so a runtime failure without a failed run still shows.                                                                                                                                                                                                   | Dropped runtime failures were a review finding.                                                                                      | agent call (review mem_odxhujkw4xld) |
| A snoozed thread doesn't count as waiting until T3's own snooze rule raises it again. A settled thread hides its failure or unread result, but a question, approval or guest request on it still shows.                                                                                                                                                                                                                                                              | Follows T3's snooze and settle rules.                                                                                                | agent call                           |
| Approvals are dated by the pending request, questions by when they were asked, a runtime failure with no failed run by the thread's last update; other rows by the latest run's end. Ages show as "now", "5m", "3h", "2d" and refresh once a minute.                                                                                                                                                                                                                 | not recorded                                                                                                                         | agent call                           |
| Pull requests merges every pull request linked to a live thread, across threads and machines, by host, repository and number. The freshest synced snapshot decides open or closed. Dismissed stack links are left out.                                                                                                                                                                                                                                               | A stale "open" on one machine must not outvote a newer "merged" on another.                                                          | agent call (review mem_odxhujkw4xld) |
| Pull requests rank by failing checks, requested changes, conflicts, rebase needed, approved, checks passing, checks running, review required; drafts after non-drafts; then most recently updated.                                                                                                                                                                                                                                                                   | Most urgent first.                                                                                                                   | agent call                           |
| A linked pull request with no synced snapshot never counts as open. With only such links, the empty message says there are no confirmed open pull requests and gives the unknown count; with open ones listed, a footer gives the count.                                                                                                                                                                                                                             | The page must not claim there are none while some states are unknown.                                                                | agent call (review mem_kkyao764adjq) |
| Clicking a pull request opens it in T3's Pull requests page, selected and scoped to the linked thread's machine and project, like a PR link in a thread. A modified or middle click, or the in-app setting off, opens it in the browser. Thread opens the most recently updated linked thread; "+N" counts the others.                                                                                                                                               | A click that didn't select the PR was a review finding.                                                                              | agent call (review mem_odxhujkw4xld) |
| Automations shows only the latest run of each scheduled task, labelled as dispatch status (Dispatched, Running, Dispatch failed) or Blocked by policy. Failed, blocked and running tasks come first, then newest. Never-run tasks are left out unless blocked. At most 12 rows.                                                                                                                                                                                      | The server keeps no run history, and "succeeded" only means the run started. Overstated badges were a review finding.                | agent call (review mem_odxhujkw4xld) |
| An automation row's title opens its thread (or the task when it has none); the age opens Settings → Scheduled tasks on that task. Paused tasks show "(Paused)".                                                                                                                                                                                                                                                                                                      | not recorded                                                                                                                         | agent call                           |
| Each page tracks every enabled machine as loading, stale, unavailable or ready. Only a page that heard from every machine may say "nothing here"; otherwise it says Loading, Not available, or "Nothing here from the environments that answered", with a note naming the machines.                                                                                                                                                                                  | Missing data shown as all-clear was a review finding.                                                                                | agent call (review mem_odxhujkw4xld) |
| Automation rows show the machine name only when more than one machine exists. Pull request rows show the repository and number instead.                                                                                                                                                                                                                                                                                                                              | not recorded                                                                                                                         | agent call                           |

## The scheduled briefing (replaced)

The first Home opened on a scheduled briefing: an agent wrote a summary at 8 AM, noon and 4 PM Central,
and a button refreshed it. Thomas wanted an at-a-glance summary across their machines
(dec_ltatngoq7wdr, 2026-12-12). On 2026-12-19 they replaced it with the last message of their
chief-of-staff captain, which already gives that view (dec_kya3uj5brwbg).

- `HomeBriefing.tsx` and its logic are still added on this branch and removed on
  `tkstang/home-inbox-<nightly>`, so a port carries both steps.
- Its schedules were left alone. They are scheduled tasks whose prompt starts with
  `[T3 Home briefing v1]`; nothing in Home reads their replies any more.
- Home can't fetch from Switchboard's MCP endpoint itself: it has no CORS, checks for exact `https`
  origins, and its tokens can act (mem_zo7cf7mfx7ky). [home-reader.md](home-reader.md) has the separate
  read-only endpoint that came later.

## Open on start and the shortcut

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                           | Why                                                                                                                                                                                                            | Decision                                               |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| "Open on start" is in Home's options button, off by default, stored per device.                                                                                                                                                                                                                                                                                                                                                    | Optional; the draft landing stays the default.                                                                                                                                                                 | agent call                                             |
| It applies only when the document loaded at `/` (a launch, or a reload there) and only to the index route's first decision. Reaching `/` later from another page opens the normal draft.                                                                                                                                                                                                                                           | Redirecting every visit to `/` was a review finding; detection by history index was another.                                                                                                                   | agent call (review mem_odxhujkw4xld, mem_kkyao764adjq) |
| Home replaces the draft landing only once a non-archived project exists. With none, it waits until every machine has bootstrapped, then shows the landing (the setup screen). Once the landing shows, adding a project there does not jump to Home.                                                                                                                                                                                | The no-projects setup screen must never be hidden.                                                                                                                                                             | agent call                                             |
| A Home icon is the first item in the sidebar footer row. Unlike Pull requests, Issues and Usage, it can't be hidden in the navigation settings.                                                                                                                                                                                                                                                                                    | not recorded                                                                                                                                                                                                   | agent call                                             |
| ⌘⇧0 (Ctrl+Shift+0 off Mac) opens Home by default; Settings › Custom T3 › Home changes the keys, per device. Chosen keys win over a T3 keybinding on them, and Settings names the one they replace. The default yields to any user or server keybinding on the chord. Both yield to a focused terminal or preview, dialogs, menus, listboxes, the command palette, open modals, key repeat, keybinding capture and IME composition. | Thomas wanted their own keys, ⌘⇧H. Mod+Shift+0 was free in T3's defaults. It stays client-side because keybinding commands are a server-validated enum; a real `home.open` command would need a server change. | dec_m6nzxlahhcvi (choosing keys); the rest agent call  |

## Known gaps

- Chosen Home keys that T3 also handles in the capture phase, such as Composer: Stash (⌘S), go to
  whichever registered last, so with a thread open the T3 command can win.
- Checked, not a live issue: `HomeStartupGate` renders nothing with Open on start on,
  no project and machines still bootstrapping, so `IndexDraftLanding`'s 5-second
  primary fallback never starts. That fallback only picks among existing projects,
  and the landing itself renders nothing in that state, so the screen is the same.
  With any project, Home opens immediately without waiting for the primary.

## Key files

Under `apps/web/src/`; the pages themselves are listed in [home-inbox.md](home-inbox.md).

- `components/home/HomePage.tsx`: the layout with its tabs, Home's data, the Pull requests and
  Automations pages and the PR opener.
- `components/home/homePage.logic.ts`: pure derivations (waiting, pull requests, automation runs,
  coverage). Tests in `homePage.logic.test.ts`.
- `components/home/homePreferences.ts`: Open on start, startup detection, the shortcut's keys and
  match. Tests in `homePreferences.test.ts`.
- `components/home/HomeStartupGate.tsx` and `HomeShortcut.tsx`.
- `components/settings/HomeSettingsPanel.tsx`: choosing the keys.

Storage: Open on start is `localStorage["tkstang:home:open-on-start"]` (`"true"` or
absent) and chosen shortcut keys are `localStorage["tkstang:home:shortcut"]` (such as
`mod+shift+h`, absent for the default), per device.

## Constraints shared with the rest of the fork

- English-only strings; the translation catalogs stay untouched and the i18n step
  of `check:changed` is the accepted failure. Home reuses existing translated
  strings where the text is identical. (dec_a5lwoosesmiv)

## Ports

Conflicts that needed judgment when the feature moved to a new nightly (`fork/dry-run.sh` prints these).

- **6288** (2026-12-15), no conflict: `hasUnseenCompletion` now reads `source.latestRunQuiet`, so `HomeThread` picks it alongside `pendingRuntimeRequest`. The new `action` status (#55660, a wait on a manual step, `input` before 6288) lists as Input, or as Blocked when it comes from a reply.
