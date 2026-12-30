---
title: "Bulk send and group selection"
description: "One message to several threads, and acting on several groups together."
---

# Bulk send and group selection

It builds on Spaces, space dots, sidebar calm and Overview send. Edits in upstream files are marked `custom: …
(tkstang/bulk-send)`. Select several thread groups and act on them together, send one message to several
threads, and mark several read or unread with Undo. Decisions live in the `t3-home-design` Meta (`dec_…`
below).

**Why.** T3 could select several threads but not send them anything, and could not select several
groups at all. Thomas wanted to send the same skill to many threads at once, such as catch me up or
next steps (2026-12-22), and to act on several groups from one right-click menu (2026-12-23).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `t3-home-design` with `replaces` and
> update this page in the same change.

## Behavior

**Selecting groups** (dec_j3g3u2ipg2sj). Cmd-click a group heading (Ctrl outside macOS), or press
Cmd+Enter on it, to select it or take it out. A plain click still folds the group, and clears the
selection; so do Escape and opening a thread. Threads or groups are selected, never both.

**Their menu.** Right-click a selected heading or use its ⋯ button. Open as split and Send message come
first, followed by the [bulk snooze actions](snooze-all.md), Settle finished and Mark all as read. **Organize** holds the Space choices.
Show only these and Collapse or Expand follow. One group also has its own actions in the
[same order](menu-order.md). The + menu in the dots row names the selected groups, "New Space from Metas" or "from 3
groups", in place of its list of groups (dec_5n5wck3xwlcf). A permanent Space takes the groups; a
temporary one shows them (dec_7hct5vpd4a5y).

- A group's threads are the ones this sidebar lists in any section, closed ones included: not rows
  the Space or the Filters leave out, nor a row under Other Spaces. The four snooze actions are the exception. They use loaded membership across Spaces and Filters.
- **Send message to N threads** leaves out settled and snoozed ones, which a message would bring
  back. The dialog checks again before sending, including on Retry.
  Selecting such a thread by itself still sends to it.
- **Show only** works in All, Unspaced and any Space, not in Automations or a Custom filter. A
  button beside the Space's name says what is shown and ends it. It is not stored.
- **Settle finished** leaves out threads that are working, have a plan to approve, waiting on the
  user or on something else, failed and unseen, or snoozed. It also settles
  finished threads whose result hasn't been read.

Opening the selection or a group as a split is its own feature: [open-as-split.md](open-as-split.md).

**Thread menus.** The selection and its highlight are T3's own; Thomas said they need no checkboxes.
Several selected threads gain Send message (N)… and Mark read (N); one thread gains Send message….
Marking several read or unread shows one Undo in the sidebar's footer. Collapse all groups and
Expand all groups are in the Sort and fold menu ([sidebar-sort.md](sidebar-sort.md)).

**The mini composer** (dec_sxjgyi3hce64, which replaced dec_mthwg3blyqoj). One text box and the
threads as chips that can be taken out. No model picker or attachments: each thread keeps its own
model. `$` searches the skills the threads have; ↑ ↓ choose, Enter or Tab inserts. Enter sends,
Shift+Enter adds a line.

| A thread that…                                  | What happens                                                        |
| ----------------------------------------------- | ------------------------------------------------------------------- |
| has an open question, approval or other request | grayed out and skipped (dec_sxjgyi3hce64), checked again on sending |
| is only **Blocked** on a question in its reply  | gets it: a message is what it waits for                             |
| can't be operated from this device              | grayed out and skipped, with the reason                             |
| lacks a skill the message names                 | grayed out and skipped, with the reason                             |
| has a skill list not known yet, or is offline   | not treated as lacking the skill                                    |
| is working                                      | gets the message queued behind its turn                             |
| is settled                                      | gets it, which reopens the thread; the dialog says so first         |

Skipping replaced an earlier design that queued the message behind the open question. Queued, it would
arrive only after the work that follows the answer, and a Codex thread can end its turn with the
question still open, so the message could go out before the answer. Thomas chose to just not allow it
(2026-12-23). A Blocked thread has no question card, so none of that applies
([reply-asks.md](reply-asks.md), [one-build.md](one-build.md)).

Every thread is sent to at once and keeps its own result. When all went out, the dialog closes with
one notice. After a failure it stays open with the text, and **Retry** goes to the failed threads
only. An unconfirmed send is never repeated, since it may have arrived. **New message** starts over,
and so does emptying the box. A kept message counts as delivered only while its text is unchanged:
opened for other threads and rewritten, it goes to all of them. If that rewrite fails and you
restore the original text, Retry still skips threads that got or may have got the original.

A message survives closing the dialog until it is sent or emptied, in this window until reload.
That includes text typed after an unconfirmed send. A send goes on if the dialog is closed.
A failure then shows a notice that opens it again.

Agent calls, not decided by Thomas: snoozed threads stay out of Settle finished; a kept message
skips threads that already have it when the composer opens for other threads.

## Phone

The selection bar's More menu and a long press on a group heading open `BulkSendSheet`.
Group recipients come from the filtered partition before folding. Keep them separate from
the heading's own section keys, nested groups and the extra rows from Other Spaces.
The phone also checks its current list of open question cards at preview and dispatch.
It sends with the mobile creation source. Keep a failed recipient’s message editable even if
the new text makes that recipient ineligible, and show the reason next to its name.

The Mac and phone share delivery history, recipient checks and single-attempt dispatch in
`packages/tscode-shared/src/mobileSpaces/bulkSend*`. The Mac closes on success as before.
The phone shows results until dismissal. Closing the sheet by any route clears a completed
message and the list of recipients left out. A send can finish after dismissal. If it fails or goes
unconfirmed, **Open** returns to its results. SQLite keeps unfinished drafts through suspension and
restart. Resume message marks interrupted sends unconfirmed. Never replay them on startup.

## How it works

- `bulkSendStore.ts` runs the send outside React. Its `sending` flag is set in the same tick as the
  send starts, which is what stops a second Enter. Within a draft, each thread keeps its delivery
  history by message text so a partial rewrite can't erase an earlier delivery.
- It sends one attempt with `resendAfterSocketLoss: false`, unlike the Home report. A lost connection is
  then "unknown" at once. With resends, a second drop could report a delivered message as failed,
  and Retry would send it twice. It also skips `startComposerTurn`, which subscribes to each
  thread's full detail.
- A send with no answer in 15 seconds counts as unknown. A machine known to be offline fails at
  once, before anything leaves.
- A skill is "missing" only when the thread's own folder has a finished scan. Folders are scanned
  once the message has a `$`.
- Marking read sends the same time as the row's status mark. The server moves a visit back only
  with mark-unread, so undoing Mark read puts it just before the latest completion, not at the
  exact earlier time. The thread is unread again either way.
- Show only is `SpaceNarrowing.shownOnly` on the narrowing the header dropdown already uses.

## Updating T3

Upstream files it edits: `Sidebar.tsx`, `SidebarThreadGroup.tsx`,
`showThreadUndoNotice.ts`, `SidebarThreadUndoNotice.tsx`, `chatRouteCommands.ts`, `__root.tsx`.

`Sidebar.tsx` builds a group's threads from the section lists. **Don't use `searchableThreads`**: it
keeps rows that a Space or the Filters hide, and a message would go to threads nobody sees.

Checks after a T3 update:

- Cmd-click two headings, then a thread: the headings lose their highlight.
- Send to an idle, a working and a waiting thread: one sent, one queued, one skipped, one notice.
- Hold Enter in the composer: each thread gets the message once.
- Mark several read, then Undo: they are unread again.

## Known gaps

- A Space window has no Sort and fold menu, so no Collapse all there, and no Show only. Escape clears a
  selection only in the main window.
- Collapse all covers the headings listed at the time, not those in a closed section.
- A provider that never scans folders has no known skill list, so its threads are never skipped for
  lacking a skill.

## Key files

`apps/web/src/groupSelectionStore.ts` and, under `apps/web/src/components/sidebar/bulk/`:
`BulkSendDialog.tsx`, `skillCompletion.tsx` (the `$` list, shared with
[home-pull-requests.md](home-pull-requests.md)), `BulkGroupItems.tsx`, `bulkThreadActions.ts`,
`bulkRead.ts`; `narrowToGroups` in `spaces/spaceNarrowing.logic.ts`.
Shared with the phone, in `packages/tscode-shared/src/mobileSpaces/`: `bulkSend.logic.ts` (who is skipped and why),
`bulkSendStore.ts` (the send), `bulkSendTargets.ts` (live thread state, the message and its outcome). Tests: `bulkSend.test.ts`, `groupSelectionStore.test.ts`,
`spaceNarrowing.logic.test.ts`.
