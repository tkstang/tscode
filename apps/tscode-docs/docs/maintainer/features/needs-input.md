---
title: "Needs Input"
description: "The section for threads waiting on an answer or approval, and why they go back to their place."
---

# Needs Input

The web list opens with [captain tiles](captains-list.md#tiles-in-the-ordinary-list), [Superpinned](superpin.md),
Needs you and [Pinned](pinned-only.md), skipping empty sections. A waiting thread still keeps its place in Pinned, its group or Active and returns there once answered. A captain stays on its tile.

**The section is titled Needs you since 2026-12-23** and also lists threads labelled
**Blocked**, whose last reply asks something without a question card
([reply-asks.md](reply-asks.md), dec_ivd3v4sgkddl). This page and the code keep the older name.

The code has no `custom:` markers; search for `needsInput`, `needs-input` and
`isThreadAwaitingUser`. Decisions and preferences live in the `tscode` Meta; each one below
carries its ID. Read them with `metas orient tscode --part decisions` or
`metas record get <id>`.

> **Before changing anything here:** if a change would reverse or weaken a decision
> or preference below, stop and ask Thomas. When they agree, record the new decision in
> `tscode` with `replaces` and update this page in the same change.

The section's styling (bold titles colored by kind, amber approvals and indigo
questions, the hairline divider) and the rule that hidden threads still list here
belong to [sidebar-attention.md](sidebar-attention.md). Listing waiting threads from other
Spaces is [every-space.md](every-space.md), and answering from the row's mark is
[sidebar-answer.md](sidebar-answer.md).

## Updating T3

It shares its rows with [the Working section](working-shelf-slots.md); resolve a conflict in one with both open.

What usually conflicts on a nightly upgrade:

- Keep the visible order, shortcut and selection order, and drag projection together. The first Pinned slot follows the requests and any Space visitor. The last is just above Active. Neither the Needs you heading nor its rows can bound a pin or take a drop. A captain tile supplies a key for navigation but no drag slot.
- Keep the all-Space partition independent of the grid. The global count still includes waiting captains. The local heading counts only its own threads. The status button unfolds the section and scrolls to its heading.

- `packages/client-runtime/src/state/threadList.ts`, when upstream changes how
  sections sort (seen at 6068, which brought upstream #51400 and its groups-first
  order; see dec_okkmikt65lmi). The shelf and Needs Input share this conflict.
- `apps/web/src/components/Sidebar.tsx`, when Spaces is merged onto Needs Input. The
  hunks no longer match the script `fork/resolve-spaces-needs-input.py` since 6431, so
  resolve them by hand, or let `git rerere` replay the last resolution. Keep both sides:
  the partition call (Spaces wraps it in `hideSidebarInboxRows`, Needs Input passes
  `needsInputEnabled`), the returned `pinnedPlaces` and `activePlaces`, and the
  empty-list guard (keep `!checkOlder &&` before `needsInputThreads.length +`).
  Review the diff afterwards, especially the older-history guard.

Checks after a T3 update (standard sidebar, not project folders):

- A waiting thread lists above Pinned unless it has a captain tile. Answer it and
  check that it returns to the exact place it left, with its group intact.
- A working thread that needs you leaves Working. A captain stays on its tile.
- A thread with a ready plan stays in its place with its Plan Ready label.
- Waiting threads list flat, newest send first unless Quickest first is chosen, each with its project icon.
- The heading shows a count and collapses; collapsed, only the open thread's row
  stays. The section disappears when nothing waits.
- Dragging a Needs input row only drops it as chat context; nothing can be dropped
  into the section or onto its heading.

## Behavior

Outside a [snoozed Space](snooze-space.md), a thread held by that snooze takes the place it would have without the need. The open Space sees its own needs.

| Behavior                                                                                                                                                                                                                                                                                                                                                | Why                                                                                                                                                                                                       | Decision ID                                                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Needs you follows Captains and Superpinned, above Pinned. A captain stays on its tile.                                                                                                                                                                                                                                                                  | Keep the chosen threads within reach without pushing questions below every ordinary pin.                                                                                                                  | dec_dwhea3nhdpou, replacing the earlier order of 2026-12-30     |
| A thread counts as waiting when it has a pending approval, a pending question, a subagent request or a pending guest message, or is Blocked on its reply. A ready plan does not count: it stays in its place with its Plan Ready label.                                                                                                                 | The server keeps any unused proposal actionable, so abandoned plans would pile up here, and a plan could arrive while background work still held the thread. Easy to add back if Thomas wants plans here. | dec_7tjdxjpzbiox (agent call); Blocked: dec_ivd3v4sgkddl        |
| A waiting thread keeps its place in Pinned, its group or Active while it waits, and returns there once answered. The rows around it do not move.                                                                                                                                                                                                        | Thomas asked for a section that behaves like Working, and the Working shelf returns a thread to the slot it left.                                                                                         | Thomas, 2026-12-10 (mem_qgxygxvehrpd); follows dec_gwfufgoovyha |
| Needs input takes precedence over Working: a thread that is working and waiting lists only in Needs input.                                                                                                                                                                                                                                              | not recorded                                                                                                                                                                                              | agent call                                                      |
| Snoozed and settled threads stay in their shelves even when they wait, except a settled one with a question in the [panel](needs-you-panel.md).                                                                                                                                                                                                         | not recorded                                                                                                                                                                                              | agent call                                                      |
| Rows list flat, with no thread-group headings, each with its own project icon. Newest send first, or the [quickest first](sidebar-sort.md).                                                                                                                                                                                                             | What matters is which project a waiting thread belongs to, not its group.                                                                                                                                 | Flat rows: Thomas (mem_ub7gelvntcg2)                            |
| The section appears only while at least one thread waits. Its heading reads "Needs you" with a count and collapses. The open or closed state is saved per device (`t3code:sidebar:needs-input-expanded`, open by default). Collapsed, it still lists the open thread's row. Right-click the heading to show or hide blocked threads (dec_ic3qo4xnb7wc). | not recorded                                                                                                                                                                                              | agent call                                                      |
| Rows draw as full cards, like Pinned, Active and Working. Calm and Zen draw all of them as one line ([sidebar-calm.md](sidebar-calm.md)).                                                                                                                                                                                                               | not recorded                                                                                                                                                                                              | agent call                                                      |
| The section takes no drops, its heading included. Its rows drag out only as chat context and then stay where they are.                                                                                                                                                                                                                                  | Added after the Sol review; the reason beyond that is not recorded.                                                                                                                                       | agent call (finding mem_lwcdyy522zmp)                           |
| The section is off in the project-folder layout.                                                                                                                                                                                                                                                                                                        | not recorded. The Working shelf is off there too because "folders already separate the work" (code comment).                                                                                              | agent call                                                      |
| The section is always on: a constant (`NEEDS_INPUT_SECTION_ENABLED`), not a setting. It does not depend on the Working shelf setting.                                                                                                                                                                                                                   | not recorded                                                                                                                                                                                              | agent call                                                      |

## Key files

- `packages/client-runtime/src/state/threadList.ts`: `isThreadAwaitingUser`, the
  `needsInput` section, precedence in `resolveThreadListSection`, and the place-keeping
  in `partitionThreadList`.
- `apps/web/src/components/Sidebar.tsx`: `NEEDS_INPUT_SECTION_ENABLED`, the expanded
  key, the list order (header and rows before `pinned-header`), the optimistic-drop
  section, context-only drags and the section header.
- `apps/web/src/components/Sidebar.logic.ts`: `needs-input-header` marker and drop
  rules (`resolveSidebarDropTarget`, `resolveSidebarDropVerb`, `planSidebarThreadDrop`).
- `apps/web/src/components/Sidebar.drag.ts`: keeps Needs input rows in place in the
  drag projection and sizes them as cards.
- `apps/web/src/components/sidebar/SidebarThreadGroup.tsx`: no group outlines in Needs
  input.
- `apps/web/src/components/sidebar/SidebarListMarkers.tsx`: the `needs-input` shelf
  header.
- Tests: `packages/client-runtime/src/state/threadList.test.ts`,
  `apps/web/src/components/Sidebar.logic.test.ts`.

## Constraints shared with the rest of the fork

- English-only strings; the translation catalogs stay untouched and the i18n step of
  `check:changed` is the accepted failure. (dec_a5lwoosesmiv)
- It builds on the Working shelf patch, which is kept on every nightly.
  (dec_gwfufgoovyha)

## Ports

The iPhone keeps its current Inbox. The web section order follows later on the phone.

Conflicts that needed judgment when the feature moved to a new nightly (`fork/dry-run.sh` prints these).

- **6288** (2026-12-15), `threadList.ts` `activePlaces`: same spot as working-shelf-slots. Kept upstream's flat folder sort and this branch's `[...active, ...activeWorking]` in the order-key sort.
- **6431** (2026-12-18), `Sidebar.tsx`: upstream reuses the partition's cached `searchableThreads` unless a drop is pending. The pending-drop list starts with `needsInputThreads`, like the partition's.
- **6600** (2026-12-22), `SidebarThreadGroup.tsx`: upstream #61472 replaced the local `pinnable` with `threadGroupPinnable(section)`; the group menu's call adds `section !== "needsInput"` beside working-shelf-slots' `"working"`.
