---
title: "Nested threads"
description: "Threads listed under the thread that started them, and dragging them in and out."
---

# Nested threads

Edits in upstream files are marked `custom: … (tkstang/thread-nesting)`. Decided in dec_w37jibdi7tak and
dec_wa25hzu35hw2 of the `t3-home-design` Meta.

**Why.** Threads that agents start used to list beside every other thread. Thomas really liked the
design review's idea of folding them under the thread that started them, as long as a nest can be
undone: some started threads are closely related, others were only started there because that thread
had the context (2026-12-22).

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision in `t3-home-design` and update this page in the same
> change.

## Behavior

A thread that an agent started from another thread lists under that thread.

- The starting thread's row starts with **the same arrow as a group heading**, and shows no number
  (dec_5avsacjgoxmj in `custom-t3`: a small count at the end of the row was easy to miss). A click
  shows the threads below it, indented. They are folded by default, and the choice is stored per
  device.
- **The line beside nested threads is a group's curve, but dashed,** inside groups and outside them
  (dec_3u7rlskfdqaa in `custom-t3`, 2026-12-25). Thomas asked why nested threads outside a group had a plain line, which was
  a shortcut, and wanted them to look slightly different from a group's threads.
- **While folded, the arrow takes the color of the most urgent state** it hides, such as a failed or
  unread thread. Started threads listed in Needs you or Working show their own.
- **Collapse all nested threads** and **Expand all nested threads** are in the Sort and fold menu,
  under the same pair for groups. They leave collapsed groups closed: threads in one show folded or
  unfolded once it opens.
- **The link is what the server recorded**, never a guess from titles, groups or times: the launch
  link (`launchedFrom`), or without one the sender of the first message. That covers threads started
  before nightly 6627, and tasks an agent on another machine delegated here.
- **A quiet started thread goes with its parent** (dec_bouvmr3kv4lz). While the parent is in Needs
  you or Working, the threads it started list folded under it there, and return with it. Threads
  that start others are mostly in those two sections, so nesting within one section almost never
  showed. The heading counts leave them out.
- **A started thread that itself waits or works** lists under its parent while both are in the same
  section, Needs you or Working, and stays in sight when the parent is folded: folding hides only
  quiet ones (dec_wjzdymsfvujt in `custom-t3`, 2026-12-24). With its parent elsewhere it keeps its own
  row in its section, or lists under an earlier ancestor there, and comes back under its parent
  after. It counts in its section's heading either way. A parent with nothing to hide has no arrow.
- **Hold a dragged thread over another** for half a second and it nests there when let go
  (dec_ydsgqv2b62lt in `custom-t3`, 2026-12-24). The row lights up and the drag says "Nest under …".
  Moving on makes it a plain drag again, and a drag that doesn't stop still reorders. It joins the
  other thread's group, or leaves its own if that one has none. This works for any thread, whoever
  started it, and wins over the recorded link while that other thread is there. Over a nested row it
  means that row's parent. While the pointer scrolls the list from its edge, no hold begins.
- **Drag a nested thread out of its nest** to list it by itself, as Detach does. Thomas asked for a
  drop on the group's title; a drop anywhere else in the list does it too, since Working and
  ungrouped threads have no such title. Both drops have Undo.
- **Both must be in the same group** of the same Space, or both in none. A started thread also keeps
  its own place while its parent is snoozed or settled.
- While Needs you or Working is closed, the quiet threads of its rows stay in their own section, so
  closing it hides nothing else.
- **One level deep.** A thread started by a nested one lists under the topmost ancestor in its place.
- **The open thread always shows.** Its parent unfolds for it. Folding that parent, or collapsing the
  group, leaves the open thread's row and its parent.
- **Detach from …** (dec_wa25hzu35hw2) in a nested thread's menu lists it by itself on this device,
  with Undo. **Put back under …** reverses it. Moving the thread to another group takes it out of
  the nest too. A thread put under another by hand has Detach also while it lists elsewhere.
- A group's count counts the nested threads in its section, not those that went with a parent to
  Needs you or Working, as it leaves out the parent. A group with nothing else shows no heading
  until they return. **Send message**, **Settle finished threads**, **Open as split** and **Mark all
  as read** in a group's menu reach them too. **Settle group**, **Snooze group** and **Pin group** act on
  the rows under its heading only, as they leave out the parent.
- Settling a thread leaves the ones it started.
- Dragging a thread takes the rows shown under it along but orders only that thread. A nested row
  can be dragged to the composer, out of its nest or under another thread, not to a place in the order.
- Jump keys, next and previous thread, and Shift-click ranges skip folded rows.
- **Nest started threads**, on by default, is in the Sort and fold menu and in Settings → Custom T3 →
  Sidebar.

Agent calls, not decided by Thomas: a pinned thread is never nested, since folding would hide what
was pinned; a thread whose direct parent is listed elsewhere still nests under an earlier ancestor;
project folders, Snoozed and Settled don't nest; a closed Needs you or Working holds no nested
threads; dragging a thread to another group leaves the ones it started behind; several selected
threads, rows from other Spaces and threads that would end up under one they started themselves
don't nest by dragging.

## How it works

- Shells don't carry `launchedFrom`. For listed threads made by an agent over MCP, `launchLinks.ts`
  reads the thread's record once with `getThreadProjection` and `fields: []`, which the server
  answers from the thread row without runs or messages. Without a link there, one `getTurnItem` reads
  the first message's sender. Its item id follows from the thread's: `t3_thread_launch` gives both one
  id, `create_threads` ids that differ only in their first word. The answer never changes, so it is kept for good, also when there is none. Four threads are
  read at once. One failure stops that machine's reads
  for a minute, then twice as long each time, up to an hour.
- `nestThreads` runs after the sections are made and sorted. It only moves threads next to their
  parent. Inside their own section they stay in its list, so everything that counts or groups the
  section still sees them. Those whose parent lists in another section leave their list and come
  back in `carried`: `withCarried` puts them after that parent where the drawn order is built, and
  counts, groups and drops of either section don't see them. It also puts a waiting or working
  one after the parent it lists under. Anything that acts on
  every thread of a group, in any section, must use `withCarried` too, or it silently skips them.
- Nested rows are drawn inside their parent's list item and are not items of the sortable list. A
  drop reads its neighbours' order keys, and a nested row's key belongs to another place in the
  list. `pinnedRows` and `activeRows` in `Sidebar.tsx` are the sections as a drag sees them.
- `nestedDrop.logic.ts` covers what the drop planner can't see. When a group's only listed row is
  dragged, the first row nested under it joins the planner's list, hidden. It then keeps the
  group's place, and its pin, as the next member always has. A drop below a row uses that row's own
  key, not the one it stands in for.
- Nothing nests under a filtered thread that lists only because it is open.
- Stored in localStorage under `t3code:custom:thread-nesting:v1` and
  `t3code:custom:thread-launch-links:v2`.

- `nestDrop.ts` watches a drag beside dnd-kit. While it has a target, `moveThreadContextDrag` in
  `Sidebar.tsx` treats the drag like one outside the list, so the rows go back to their places and
  nothing sorts. In Pinned and Active the rows have moved aside by then, so the row dnd-kit has the
  drag over is the target there, not the one under the pointer.
- Sorting shows section labels that the list loses during a hold. The scroll position is set back by
  their height, not to where the drag began, which would jump a list that has scrolled since.
- Where the user put a thread is saved per device as `placed`, and `startedBy` answers with it first.
  A drop can't put a thread under one it started. Going back by Undo or the menu can, so that ends the
  newest other place in the circle instead (`endCircle`).

## Updating T3

Upstream files it edits: `Sidebar.tsx`, `Sidebar.logic.ts`, `Sidebar.drag.ts`,
`SidebarThreadRow.tsx` and `SidebarThreadGroup.tsx`. If upstream adds `launchedFrom` to shells, read
it there and delete `launchLinks.ts`.

Checks after a T3 update:

- Unfold a thread and drag it: its rows move with it, and only its own place changes.
- Open a nested thread, then collapse its group: the open row and its parent stay.
- Reload: no thread is read again.
- Hold a thread over another, in Active and in Working: it lights up and nests. Drag it back out.

## Ports

None yet.

## Key files

Under `apps/web/src/components/sidebar/nesting/`: `threadNesting.logic.ts` (the rules),
`useThreadNesting.ts` (the list and what is shown), `launchLinks.ts` (the reads),
`threadNestingStore.ts`, `nestDrop.ts` (dragging), `ThreadNestArrow.tsx`, `NestedRows.tsx`,
`nestMenuActions.ts`. Tests:
`threadNesting.logic.test.ts`, which checks over many generated lists that no thread is lost or
listed twice, and `threadNesting.browser.test.tsx` for the reads, the menu, what folding keeps in
sight and dragging.
