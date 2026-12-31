---
title: "Pinned"
description: "Pinned has a heading and lists only pinned threads. The rest of their groups stay in the main list."
---

# Pinned

Edits in upstream files are marked `custom: … (tkstang/pinned-only)`.

**Why.** T3 moves a whole group to Pinned as soon as one of its threads is pinned, and names the section only during a
drag. Thomas couldn't tell what he had pinned: 15 pins had 25 other threads with them (2026-12-28). He asked why a group
should show there at all for one pinned thread.

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision in the `tscode` Meta and update this page in the same change.

## Behavior

- **Pinned lists only regular pins** (dec_kufnjx3hlakn in `tscode`). The other threads of their groups stay in the main list, where a
  [subgroup](group-nesting.md) stays inside its outer group.
- **One pinned thread of a group lists as a plain row. Several list under the group's name.** So a group can have a heading in
  Pinned and one in the main list. A thread away in Needs you or Working still counts, so its heading stays while others list there. One that the Space or the
  filters leave out doesn't.
- **A subgroup with a heading in Pinned is inside its outer group there too.** The outer heading then shows even when none of its own
  threads are pinned, and moves by the pinned ones inside it.
- **Pinned has a heading at rest, with a count** (dec_fmaxruk3sj7z). **Active** marks where it ends. Neither shows while nothing is pinned. The
  two headings [fold independently](sidebar-sort.md#behavior) (dec_arc3iqs3crlx). When the last pin leaves, Active shows its rows because there is no heading to reopen it.
  The Metas view labels its main list itself. [Superpinned](superpin.md) has its own count above Needs you.
- **Pin group** pins the threads listed under a heading, not those away in Needs you or Working. One that joins the group later isn't pinned, so it lists in the main list.
  **Unpin group** takes off every regular pin in the group. Both actions skip superpins.

Agent calls, not decided by Thomas:

- The two headings fold apart. A group that was folded in Pinned before opens there once.
- A drop in Pinned, or out of it, leaves a thread in its group, unless it lands under another group's heading. T3 takes it out of the group,
  which a row without a heading wouldn't show.
- A grouped thread dragged from Pinned to the threads of no group is unpinned and goes back to its place in its group, not to where it was
  dropped.
- An unpinned thread dropped on a subgroup in Pinned only joins that group, as the drag says ("Move to …"). It isn't pinned, so it lists in the main list.

## How it works

- `partitionThreadList` takes `pinnedThreadsOnly` and then skips `placePinnedGroups`. The web sidebar and the [iPhone](#ports) set it.
- `pinnedHeadings` decides which groups have a heading. `loosePins` are the pinned threads without one: `useSidebarOutlines` never gets them,
  so everything that reads an outline takes them for ungrouped rows. Their `group` is still set.
- The main list sorts with the pinned members as context, as it does with snoozed ones. A group nobody arranged keeps its place when its first
  thread is pinned. An arranged one takes its next thread's place, since the server can't change a pinned thread's place in the main list.
- `keepsGroup` in `planDrop` is the drop rule. `returnsToGroup` holds such a drop without an order, as Settle does.
- The headings are T3's own drag labels, `SidebarDragBoundary`, with a `count`. A label that shows at rest takes no new room when a drag starts,
  which `labelGrowth` in `handleThreadDragStart` accounts for.

## Ports

The iPhone uses the same rules for regular pins. The new superpin rules follow later. `PINNED_THREADS_ONLY` in `apps/mobile/src/lib/pinnedThreadsOnly.ts` goes to
everything that must agree: the list (`buildThreadListItems`), the places moves are planned from (`getThreadListOrderedSection`), the hold on a move
(`createPendingThreadOrderHold`) and the arrange sheet's preview (`threadArrangementPreviewTops`). T3's own rule stays the default, for `apps/mobile-nitro`.

- The iPhone uses the Mac's `pinnedHeadings`. A single pin lists alone unless its group holds a
  [subgroup with a heading](group-nesting.md#ports). A subgroup with several pins keeps the outer heading even when
  the outer group has no pins of its own. The section headings are rows of their own, `list-section`.
- The Inbox has no Pinned, and a search has no headings.

## Updating T3

Run `groupNesting.browser.test.tsx` and `superpin.browser.test.tsx`, then:

- Pin one thread of a group, then a second: the first lists alone, then both under the group's name.
- Drag a pinned thread above and below the others, and into the main list. The list doesn't jump when the drag starts, and the thread keeps its group.
- Scroll halfway down a long list and lift a thread. It stays under the pointer.
