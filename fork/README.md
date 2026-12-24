# Thomas's custom T3 Code

A personal fork of [T3 Code](https://github.com/pingdotgg/t3code) that ships only a web client. The
official desktop app loads it through **View → Use Custom Frontend…**; the servers, desktop shell and mobile
apps stay stock. It is made for one person and not meant for general use.

**Why a fork.** Thomas runs many agent threads at once, across several Macs, for work and personal projects.
The stock sidebar lists them together, and it was hard to see which ones needed an answer. Almost everything
here serves three aims: show what needs Thomas, hide what doesn't matter now, and act on many threads without
opening each one.

**Why web only.** Work that also changed the server, desktop or wire contracts would conflict with
every nightly, and would stop matching the official app. Settings the fork adds therefore live in the
browser storage of each device, never on the server.

## Features

Each page says why Thomas wanted the feature, what it does, the decision behind each choice, and what to check
after an upgrade.

### See what needs you

| Feature                                                | What it does                                                                                             |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| [Needs you](features/needs-input.md)                   | Threads waiting on an answer or approval list at the very top, and go back to their place once answered. |
| [Blocked](features/reply-asks.md)                      | Also lists threads that asked for something in a reply, without T3's question card.                      |
| [Working](features/working-shelf-slots.md)             | Every working thread in one place, pinned and grouped ones too.                                          |
| [Attention and filters](features/sidebar-attention.md) | Status totals, unread marks, rules that hide threads, and a Space for automations.                       |
| [Every Space](features/every-space.md)                 | Switches that bring other Spaces' waiting, blocked or working threads into the open one.                 |

### Keep threads apart

| Feature                                            | What it does                                                                                  |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Spaces](features/spaces.md)                       | Named sets of projects, groups and threads. The sidebar shows one at a time; swipe to switch. |
| [Space drop-down and dots](features/space-dots.md) | How Spaces are switched, styled and made, including temporary ones.                           |
| [Space windows](features/space-window.md)          | One Space in its own window.                                                                  |
| [New-thread picker](features/new-thread-picker.md) | Choose a new thread's group first, and see which Spaces it will list in.                      |

### A calmer list

| Feature                                      | What it does                                                                      |
| -------------------------------------------- | --------------------------------------------------------------------------------- |
| [Calm and Zen](features/sidebar-calm.md)     | One-line rows, and status marks that can be clicked.                              |
| [Sort and fold](features/sidebar-sort.md)    | Orders for the list, and folding every group at once.                             |
| [Nested threads](features/thread-nesting.md) | Threads an agent started fold under the thread that started them.                 |
| [Captains](features/captains-list.md)        | A hat in the footer lists the threads that coordinate others, with their reports. |

### Act on threads

| Feature                                               | What it does                                                                 |
| ----------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Answer from the sidebar](features/sidebar-answer.md) | Answer a question or approval from its mark, without opening the thread.     |
| [Bulk send](features/bulk-send.md)                    | Send one message to several threads, and act on several groups together.     |
| [Split panes](features/splits.md)                     | Up to six threads side by side.                                              |
| [Open as split](features/open-as-split.md)            | Open a selection, a group, or the Needs you or Working section as one split. |
| [New thread beside](features/new-beside.md)           | ⌃⌘N opens a new thread next to this one, in its project and group.           |
| [Voice mode](features/voice.md)                       | Ask what is waiting, hear a thread, and answer or start one by speaking.     |

### Home

| Feature                                            | What it does                                                                                |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| [Home and Inbox](features/home-inbox.md)           | Tabs for a chosen thread's latest report, threads to act on, pull requests and automations. |
| [Sending from Overview](features/overview-send.md) | Answer the report's choices, or message any thread it mentions.                             |
| [Other apps' sessions](features/home-reader.md)    | Lists waiting sessions from other coding apps in the Inbox.                                 |
| [First version of Home](features/home.md)          | What Home may list, opening it at startup, and its history.                                 |

[What makes them fit together](features/one-build.md) covers edits that belong to no single feature.

## How the work is organized

- **`main` is the app** (dec_scwjbvc4u46v). It is upstream at one nightly plus everything on this page, and every
  installed build comes from it. The nightly must match the T3 version Thomas runs:
  `git describe --tags --abbrev=0 --match 'v*nightly*'` names it.
- **Work on a short branch from `main`, in its own worktree.** Squash a feature or fix into one commit that says
  what it does, so it can be reverted, and merge it once its checks and review pass. Delete the branch after.
- **Pushing and installing don't wait for Thomas to test** (dec_pyvzhfi2wm2d, dec_ifqq7qznyfsw). What he hasn't
  tried goes on the testing list in the `custom-t3` Meta.
- **Feature pages change with the code,** in the same commit. Before changing how a feature behaves, read its
  page and check the decision it cites. Many pages name a `tkstang/<feature>-<nightly>` branch: until 2026-12-24
  each feature had one per nightly. Those branches are history; the `custom: … (tkstang/<feature>)` comments in
  the code still mark what belongs to a feature.
- **Decisions live in Metas,** Thomas's private decision record: `custom-t3` for the fork, `t3-home-design`
  for the December 2026 sidebar redesign and Home's next design, `switchboard` for the services voice and Home
  read. The `dec_…` IDs on each page point there. Ask Thomas before reversing one.
- **Keep upstream's files close to upstream's.** New code goes in the fork's own files, and an edit in an
  upstream file stays a line or two. That is what keeps updates cheap.
- **Fork tests go in fork-owned files,** next to the fork's code. Tests added to upstream's files conflict on
  updates. Some upstream files still hold ours, and `port-review.sh` lists them; move them out when one
  conflicts. A test that needs upstream's private setup may stay.
- **T3's own name and links stay.** This frontend runs inside the official app, so there is no rebranding. Only
  a link that would send a problem in the fork to upstream is wrong here.
- **English only.** New text isn't translated, because regenerating the catalogs would conflict with every
  nightly. The i18n check fails as a result, and that is accepted.
- **This repository is public.** Keep private names, machine addresses and accounts out of pages, tests and
  commit messages.
- **The phone app is apart for now,** on its own branch.

## Moving to a newer nightly

When Thomas wants something in it, not on a schedule (dec_ogolgcbsb3g3). T3's updater installs only the newest
nightly and its database moves one way, so T3 is updated first and the fork follows the version it got.

1. `fork/dry-run.sh <tag>` shows what will conflict. The daily check does the same for the newest nightly, in the
   issue "Nightly dry run".
2. On a branch from `main`, `git merge --no-ff <tag>`. Resolve the conflicts in the merge commit and nothing
   else; each further fix is its own commit. Turn on `git config rerere.enabled true`. For a conflict that needed
   judgment, add a dated line under "## Ports" in that feature's page.
3. Go through `fork/port-review.sh <tag> <remote>/main`, where the remote is this fork. A clean merge proves little:
   - Change each new or changed setting and confirm it still does something you can see, also in what the fork
     replaced: the sidebar, split panes, Home and the voice panel.
   - Open each entry point it lists, such as the command palette, a menu or a shortcut.
   - Read the files both sides changed. Judge each new outside link.
   - Disable each listed GitHub workflow that has no check for upstream's repository.
T3's own guide in `docs/user/custom-frontends.md` tells agents to rebase a fork. Don't rebase this one: `main` is
public, and merges are what keep earlier conflict resolutions.

4. `fork/check.sh`, an independent review, then merge into `main` with a merge commit, never squashed: the next
   update needs that history.

When upstream ships its own version of a fork feature, decide which stays and remove the other in one commit.

## Installing a build

From a clean `main`, run `fork/check.sh`, which also builds, then `fork/install.sh <ssh-host>`. **T3 watches the
folder and reloads its window once the new build is in place.** Agents keep running, but it interrupts whoever is
typing. After a move to a newer nightly the folder is a new one, so Thomas picks it under
**View → Use Custom Frontend…** once. To go back, choose the newest `custom-<nightly>-backup-…` folder under
**View → Use Custom Frontend…**, or build an `installed/…` tag. **View → Restore Bundled Frontend** is T3's own.

For a live preview, run `vp run dev:web` (or `vp run dev:web --share` for a trusted tailnet) and open the printed
URL with **View → Use Custom Frontend…**. For a remote one, compare the fingerprint with the one in the terminal
first: the page runs with the desktop's permissions. See
[the loader guide](../docs/user/custom-frontends.md).

## Scripts

Nothing here ships in the app. Each script's header says how to call it.

- `check.sh`: format, lint, types, client-runtime and web tests, and the web build.
- `build.sh`: the web build alone. It records the commit it was built from.
- `check-build.sh`: confirms the web build is of HEAD and holds every marker in `features.tsv`. Give a new
  feature a row there.
- `install.sh`: puts the build on a Mac, keeps the two newest backups, tags the commit and pushes the tag.
- `dry-run.sh`: trial-merges a nightly and lists the conflicts, changing nothing.
- `port-review.sh`: lists what a nightly can break without a conflict. Give a branch and paths to use it for another
  client, such as `apps/mobile`.
