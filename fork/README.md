# Thomas's custom T3 Code

A personal fork of [T3 Code](https://github.com/pingdotgg/t3code) that ships only a web client. The
official desktop app loads it through **View → Use Custom Frontend…**; the servers, desktop shell and mobile
apps stay stock. It is rebuilt for each nightly Thomas moves to, and not meant for general use.

**Why a fork.** Thomas runs many agent threads at once, across several Macs, for work and personal projects.
The stock sidebar lists them together, and it was hard to see which ones needed an answer. Almost everything
here serves three aims: show what needs Thomas, hide what doesn't matter now, and act on many threads without
opening each one.

**Why web only.** Work that also changed the server, desktop or wire contracts would have to be merged by hand
into every nightly, and would stop matching the official app. Settings the fork adds therefore live in the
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

- **One build.** `tkstang/custom-<nightly>` holds every feature and is the only build Thomas runs. No feature
  gets a build of its own ([one-build.md](features/one-build.md)).
- **One branch per feature per nightly,** `tkstang/<feature>-<nightly>`, merged in the order of
  `features.tsv`. Start new work from the current custom branch, then merge it back. Don't put a change in a
  merge commit: moving to the next nightly would drop it.
- **Feature pages change with the code,** in the same commit. Before changing how a feature behaves, read its
  page and check the decision it cites.
- **Decisions live in Metas,** Thomas's private decision record: `custom-t3` for the fork, `t3-home-design`
  for the December 2026 sidebar redesign and Home's next design, `switchboard` for the services voice and Home
  read. The `dec_…` IDs on each page point there. Ask Thomas before reversing one.
- **Fork tests go in fork-owned files,** next to the fork's code. Tests added to upstream's files conflict on
  ports. Some upstream files still hold ours, and `port-review.sh` lists them; move them out when a port
  conflicts there. A test that needs upstream's private setup may stay.
- **T3's own name and links stay.** This frontend runs inside the official app, so there is no rebranding. Only
  a link that would send a problem in the fork to upstream is wrong here.
- **English only.** New text isn't translated, because regenerating the catalogs would conflict with every
  nightly. The i18n check fails as a result, and that is accepted.
- **This repository is public.** Keep private names, machine addresses and accounts out of pages, tests and
  commit messages.

## Moving to a new nightly

Thomas updates T3 first, then the fork follows the version that was installed. `dry-run.sh` shows what will
conflict, `port-review.sh` lists what can break without a conflict, `port.sh` moves the branches, `check.sh` runs everything, and `stage.sh` copies the build to the
desktop. Turn on `git config rerere.enabled true` so earlier conflict resolutions replay. For a conflict that
needed judgment, add a dated line under "## Ports" in that feature's page: the file, what upstream changed, and
how the fork's change was kept. The feature pages list what to check afterwards.

A clean merge proves little, so the review also goes through `port-review.sh`:

- Change each new or changed setting and confirm it still does something you can see, also in what the fork
  replaced: the sidebar, split panes, Home and the voice panel.
- Open each entry point it lists, such as the command palette, a menu or a shortcut, in the combined app.
- Read the files both sides changed. Judge each new outside link.

## Scripts

Nothing here ships in the app.

- `resolve-spaces-needs-input.py`: once settled the `Sidebar.tsx` conflict between Spaces and Needs Input. Its hunks have not matched since 6431; use `git rerere` or resolve by hand (see [spaces.md](features/spaces.md)).
- `check.sh`: format, lint, types, client-runtime and web tests, and the web build.
- `stage.sh <ssh-host> <nightly>`: copies the build to `~/Code/t3-frontends/custom-<nightly>` on the host and checks it, after `check-build.sh` passes. It refuses a folder that already exists, and afterwards keeps only the builds for the three newest nightlies and the newest backup.
- `check-build.sh <nightly>`: confirms every feature in `features.tsv` is merged into HEAD as `tkstang/<feature>-<nightly>` and that the web build contains the feature's marker string and is newer than HEAD.
- `dry-run.sh <new-tag> [<old-nightly>]`: trial-merges each feature branch and the combined branch onto a new nightly tag with `git merge-tree`, changing nothing. It names the first feature that conflicts, lists the files, and prints the "Ports" notes of the conflicting features' docs.
- `port-review.sh <new-tag> [<old-nightly>] [<branch>] [<path>...]`: lists upstream's new settings and what reads them, changed defaults and shortcuts, new or shared entry points, new outside links, files both sides changed, and fork files upstream moved. Changes nothing. Give a branch and paths to use it for another client, such as `apps/mobile`.
- `port.sh <old-nightly> <new-tag> all|plan|pick|merge`: moves each feature to a new nightly in `features.tsv` order, cherry-picking its own commits onto the new tag, onto the feature it was built on, or onto the new combined branch, then merging it into the combined branch. It stops on a conflict; the script's header says how to resume.
- `features.tsv`: the features in assembly order, with each one's build marker.
