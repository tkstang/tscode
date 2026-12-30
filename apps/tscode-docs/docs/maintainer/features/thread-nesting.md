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
  (dec_5avsacjgoxmj in `tscode`: a small count at the end of the row was easy to miss). A click
  shows the threads below it, indented. They are folded by default, and the choice is stored per
  device.
- **The line beside nested threads is a group's curve, but dashed,** inside groups and outside them
  (dec_3u7rlskfdqaa in `tscode`, 2026-12-25). Thomas asked why nested threads outside a group had a plain line, which was
  a shortcut, and wanted them to look slightly different from a group's threads.
- **While folded, the arrow takes the color of the most urgent state** it hides, such as a failed or
  unread thread. Started threads listed in Needs you or Working show their own.
- **Collapse all nested threads** and **Expand all nested threads** are in the Sort and fold menu,
  under the same pair for groups. They leave collapsed groups closed: threads in one show folded or
  unfolded once it opens.
- **The link is what the server recorded**, never a guess from titles, groups or times: the launch
  link (`launchedFrom`), or without one the sender of the first message. That covers threads started
  before nightly 6627, and tasks an agent on another machine delegated here.
- **A quiet started thread stays where it is** while its parent waits or works (dec_6ursa3esa54p
  in `tscode`, 2026-12-26). The parent then has two rows: one in Needs you or Working, and one in its own place
  with the quiet threads under it. Before, those went along to Working, where Thomas asked why
  finished threads were listed. The parent has to keep its row, or they would have nowhere to be.
  With no quiet thread under it, it lists only in Needs you or Working.
- **Both rows are the same thread:** opening, selecting, answering or dragging either does the same.
  The arrow is on the one in its place, which counts and folds the quiet ones.
- **A started thread that itself waits or works** lists under its parent in Needs you or Working while
  both are in the same one, and is never folded there (dec_wjzdymsfvujt in `tscode`, 2026-12-24).
  With its parent elsewhere it keeps its own row in its section, or lists under an earlier ancestor
  there. It counts in its section's heading either way.
- **Hold a dragged thread over another** for half a second and it nests there when let go
  (dec_ydsgqv2b62lt in `tscode`, 2026-12-24). The row lights up and the drag says "Nest under …".
  Moving on makes it a plain drag again, and a drag that doesn't stop still reorders. It joins the
  other thread's group, or leaves its own if that one has none. This works for any thread, whoever
  started it, and wins over the recorded link while that other thread is there. Over a nested row it
  means that row's parent. Rows in Needs you take no drops. Use the thread’s usual row or the menu.
  While the pointer scrolls the list from its edge, no hold begins.
- **Organize → Nest under…** in a thread's menu, also for several selected ones, lists the threads that can hold it, with search by
  name or group, so nesting doesn't depend on dragging (dec_3kfppeprh5ss in `tscode`, 2026-12-28). It can go to other groups as a hold can.
  A pinned one has **Unpin and nest under…** in its place. Undo restores their groups and pins, keeping any newer superpin.
- **A hold that can't nest says why** (dec_3kfppeprh5ss). It did nothing, and Thomas couldn't tell that a pin was the reason. They asked
  for the pin on the thread in red, and for the same in other cases. The drag's label gives the reason. The row that is in
  the way gets a red ring, and a pin turns red on the dragged thread's own row.
  - **Held for its pin, a drag means nesting**, as any hold does: the row goes back to its place, and letting go moves nothing. The pin
    stays red for six seconds and a notice offers **Unpin and nest**. Moving on first makes it a plain drag again.
  - **Every other refusal only adds the reason.** Letting go still does what it did: a place in the order, or Settle.
    Those are: nesting is off or the list shows project folders, several threads, one that is settled, snoozed or in another
    Space, a thread that lists only because it is open, one under the dragged thread, and the thread it is already under.
    Dropping into Settled in your own order shows **Settle** and no reason, since it does something.
  - Nothing can be dragged in the Inbox, a Space's own window or the Metas. There a drag shows that.
- **A dragged row that can't move shows its name beside the pointer** from the start: a nested thread, one in Needs you
  or Working, and any thread or heading that can be dragged in a sorted list or one without groups. The row itself
  stays put, so Thomas took dragging for broken (2026-12-27). A row that moves with the pointer shows no name.
- **Drag a nested thread out of its nest** to list it by itself, as Detach does. Thomas asked for a
  drop on the group's title; a drop anywhere else in the list does it too, since Working and
  ungrouped threads have no such title. Both drops have Undo.
- **Both must be in the same group** of the same Space, or both in none. A started thread also keeps
  its own place while its parent is snoozed or settled.
- Opening or closing Needs you or Working changes nothing in the rest of the list.
- **One level deep.** A thread started by a nested one lists under the topmost ancestor in its place.
- **The open thread always shows.** Its parent unfolds for it. Folding that parent, or collapsing the
  group, leaves the open thread's row and its parent.
- **Organize → Detach from …** (dec_wa25hzu35hw2) in a nested thread's menu lists it by itself,
  with Undo. **Put back under …** reverses it. Moving the thread to another group takes it out of
  the nest too. A thread put under another by hand has Detach also while it lists elsewhere.
- A group's count counts every row under its heading, also a parent that waits or works and keeps
  its row there. **Send message**, **Settle finished threads**, **Open as split** and **Mark all
  as read** in a group's menu reach them too. **Pin group** acts on
  the rows under its heading except superpins, **Settle group** on those that don't wait or work. [Snooze all threads](snooze-all.md) also reaches working threads, subgroups and nested rows outside the current view.
- Settling a thread leaves the ones it started.
- Dragging a thread takes the rows shown under it along but orders only that thread. One that waits
  or works can't be put in another place, from either row. A nested row
  can be dragged to the composer, out of its nest or under another thread, not to a place in the order.
- Jump keys, next and previous thread, and Shift-click ranges skip folded rows.
- **Nest started threads**, on by default, is in the Sort and fold menu and in Settings → TS Code →
  Sidebar.

Agent calls, not decided by Thomas: a pinned thread is never nested, since folding would hide what
was pinned; a thread whose direct parent is listed elsewhere still nests under an earlier ancestor;
project folders, Snoozed and Settled don't nest; quiet threads stay out of Needs you as they do out of
Working, though Thomas spoke of Working only; dragging a thread to another group leaves the ones it started behind; several selected
threads (the menu can), rows from other Spaces and threads that would end up under one they started themselves
don't nest by dragging.

## How it works

- Shells don't carry `launchedFrom`. For listed threads made by an agent over MCP,
  `packages/tscode-shared/src/launchLinks.ts`
  reads the thread's record once with `getThreadProjection` and `fields: []`, which the server
  answers from the thread row without runs or messages. Without a link there, one `getTurnItem` reads
  the first message's sender. Its item id follows from the thread's: `t3_thread_launch` gives both one
  id, `create_threads` ids that differ only in their first word. The answer never changes, so it is kept for good, also when there is none. Four threads are
  read at once. A connection failure pauses reads from that machine for a minute, then twice as long
  each time, up to an hour. If the machine refuses one thread, such as a deleted one, only that thread waits.
- `nestThreads` runs after the sections are made and sorted. It only moves threads next to their
  parent. Inside their own section they stay in its list, so everything that counts or groups the
  section still sees them. Those whose parent is pinned leave their list and come
  back in `carried`: `withCarried` puts them after that parent where the drawn order is built, and
  counts, groups and drops of either section don't see them. Anything that acts on
  every thread of a group, in any section, must use `withCarried` too, or it silently skips them.
- The sections go in with the threads away in Needs you or Working at their places (`pinnedPlaces`,
  `activePlaces`), and come out with only those that hold quiet ones, in `keptKeys`. So one thread can
  be in two of the sidebar's lists: a list made of several must name each thread once.
  `sectionByThreadKey` says Needs you or Working for it, so it never sorts.
- Its row in Needs you or Working has the id `:away:<key>`, as a superpin's has `:superpin:<key>`.
  `threadKeyOfRow` gives the thread. The drop planner never sees that row. `withBusy` puts the ones
  that wait or work after the parent they list under there.
- Nested rows are drawn inside their parent's list item and are not items of the sortable list. A
  drop reads its neighbours' order keys, and a nested row's key belongs to another place in the
  list. `pinnedRows` and `activeRows` in `Sidebar.tsx` are the sections as a drag sees them.
- `nestedDrop.logic.ts` covers what the drop planner can't see. When a group's only listed row is
  dragged, the first row nested under it joins the planner's list, hidden. It then keeps the
  group's place, and its pin, as the next member always has. A drop below a row uses that row's own
  key, not the one it stands in for.
- Nothing nests under a filtered thread that lists only because it is open.
- The switch, folds and launch links stay on each device.

- `nestDrop.ts` watches a drag beside dnd-kit. While it has a target, `moveThreadContextDrag` in
  `Sidebar.tsx` treats the drag like one outside the list, so the rows go back to their places and
  nothing sorts. In Pinned and Active the rows have moved aside by then, so the row dnd-kit has the
  drag over is the target there, not the one under the pointer.
- `resolveNest` in `nestRefusal.ts` decides for the drag, its notice and the menu alike. It returns the parent or the reason. A pin
  comes last, so it is the reason only where taking it away is enough.
- A refusal that leaves the drag alone must also leave the sorting alone: `moveThreadContextDrag` claims the move, and hides it
  from dnd-kit, only for a pin.
- A superpin's usual row nests like any other unpinned row. Only that row can hold children.
  Its fixed row stays visible in [Superpinned](superpin.md) when the nest folds.
- Unpinning for a nest shows no Undo of its own (`ownUndo`), or ⌘Z would bring back the pin alone.
- Sorting shows section labels that the list loses during a hold. The scroll position is set back by
  their height, not to where the drag began, which would jump a list that has scrolled since.
- The list and [Superpins](superpin.md) use `effectiveParent`. A present, unarchived placement wins,
  then Detach stops the chain, then the recorded link applies. The list keeps circular nests visible.
  Undo and Put back break a circle at the newest other placement by timestamp.

## Sharing choices

[Edit](edit-spaces.md) merges `/nests` by child. Later timestamps win, then device id. A change always
beats one already seen. Missing means nothing to merge. Only a confirmed deletion clears a lost thread.
At 2,000 entries, forget oldest clears first. A stale device can then bring an old choice back.
If live choices alone exceed the limit, keep both copies and warn.

`threadNestingStore.ts` imports existing choices at time zero into `t3code:custom:thread-nests:v1`.
It keeps `placed` and `detached` in the old key for rollback. An older build drops the mirror flag on
save. Import its new or changed choices, never its omissions, since it trims to 500.

## Updating T3

Upstream files it edits: `Sidebar.tsx`, `Sidebar.logic.ts`, `Sidebar.drag.ts`,
`SidebarThreadRow.tsx` and `SidebarThreadGroup.tsx`. If upstream adds `launchedFrom` to shells, read
it there and delete `launchLinks.ts`.

Checks after a T3 update:

- Unfold a thread and drag it: its rows move with it, and only its own place changes.
- Open a nested thread, then collapse its group: the open row and its parent stay.
- Reload: no thread is read again.
- Hold a thread over another, in Active and in Working: it lights up and nests. Drag it back out.
- Hold a pinned thread over another: its pin turns red, and letting go offers **Unpin and nest**.
- Send a message to a thread with a finished one under it: it shows in Working too, and the finished
  one doesn't move there.

## Known gaps

- Settings doesn’t flag unsent nests. They retry on the next poll or focus. A follower that starts offline shows its own nests until the service answers.
- A superpin's own card only moves among the superpins, in a drag of its own, so holding it over a thread says nothing. Use its usual row or **Nest under…**.

## Ports

The iPhone shares the launch-link reads for [Metas](metas-view.md#ports) and keeps its own cache.
The new pin rules follow later on iPhone. It doesn’t nest the Chats list. Its Superpins and Metas pages read the shared choices.

## Key files

Under `apps/web/src/components/sidebar/nesting/`: `threadNesting.logic.ts` (the rules),
`useThreadNesting.ts` (the list and what is shown), `launchLinks.ts` (the browser cache),
`threadNestingStore.ts`, `nestDrop.ts` (dragging), `nestRefusal.ts` (what can nest, and the reasons), `NestDialogs.tsx`,
`NoDragHint.tsx`, `ThreadNestArrow.tsx`, `NestedRows.tsx`,
`nestMenuActions.ts`. Tests:
`threadNesting.logic.test.ts`, which checks over many generated lists that no thread is lost or
listed twice, and `threadNesting.browser.test.tsx` for the reads, the menu, what folding keeps in
sight and dragging.
