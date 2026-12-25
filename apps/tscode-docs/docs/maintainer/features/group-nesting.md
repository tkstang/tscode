---
title: "Groups inside groups"
description: "Two levels of thread groups: how they list, fold and move, and where the link is kept."
---

# Groups inside groups

Edits in upstream files are marked `custom: … (tkstang/group-nesting)`.

**Why.** Thomas wanted his model threads to stay a group of their own inside a bigger one (2026-12-24). Threads
under the thread that started them ([thread-nesting.md](thread-nesting.md)) say who started what; an inner group says
that a topic is part of another. He chose the design from a clickable mockup on 2026-12-25.

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision in the `custom-t3` Meta and update this page in the same change.

## Behavior

- **Two levels.** A group's menu has **Put inside** and **Take out of …**, both with Undo. A group that holds groups
  can't go inside another.
- **An inner group lists under its outer heading, above that group's own threads,** with a smaller, grayer heading.
- **Folding the outer group folds the inner ones with it** and leaves each one's own fold alone. The folded heading
  counts all their threads and shows the most urgent state among them.
- **Shift-click on a heading folds everything under it:** inner groups and the threads nested under its threads.
  Shift-click on a folded one unfolds them all (dec_2ai3oiizcthc). On a thread, Shift-click still selects a range.
- **While all of the outer group's threads are in Needs you or Working,** its heading stays, so the inner group doesn't
  jump out and back.
- **Where the outer group isn't listed,** as in a Space without it, the inner one lists by itself with the outer name in
  front. The same goes when one of them is pinned and the other isn't. A Space must list both groups to nest them.
- **Move up and Move down** change a group's place among its neighbors, inside or outside. They need Your own order,
  like dragging. Order is shared by all Spaces, as before (dec_shybn7ihr5bb).
- Dragging an outer heading takes its inner groups along.
- Menu actions such as Settle, Snooze and Pin reach only the group's own threads.

## How it works

- **T3 has no place for the link.** A group is an ID, a name and an icon on each thread. The link is stored by group ID
  in `localStorage["t3code:custom:group-nesting:v1"]`, so renaming a group keeps it (dec_7ufdhp55rjwt).
- **Inner groups are drawn inside the outer heading's list item and are no items of the list.** The drop planner reads the
  order keys of neighboring rows, and an inner group's keys belong to another place. Nested threads are left out the same
  way. So putting a group inside another writes no order keys, and taking it out returns it to where it was.
- `groupNesting.logic.ts` holds the rules. `useGroupNesting.ts` applies them to Pinned and the main list, and adds the nesting to
  the outlines of `useSidebarOutlines`.
- Moving an inner group plans a drop among its siblings alone, with the planner a drag uses. There the siblings' own rows
  stand in for threads that are away in Working. In a top-level move they must not: they hold no place in that list.
- **An outer heading with no thread of its own in the section takes no drops** and is no neighbor for a move. It has no
  order key to place anything beside.
- A dissolved group's link stays stored, since its threads may only be on a machine that is offline. The menu looks past links
  of groups that aren't loaded, and `withGroupLink` ends those that would make a third level.

## Known gaps

- Dragging can't put a group inside another, take it out, or reorder inner groups yet. Use the menu.
- A thread in an inner group can be dragged to the composer or held over another thread, but not reordered.
- The phone lists the groups separately. The link is to be shared through [Publish Spaces](mobile-spaces.md) in a document of its
  own: iPhone build 3 rejects a Spaces snapshot with a field it doesn't know.

## Updating T3

`Sidebar.tsx` has the most edits: the list items, the drawing loop and the drop code, which is split so the menu can plan a
move without a drag. `SidebarThreadGroup.tsx` wraps its heading in one more element, which is `display: contents` for a group with
nothing inside. After an update, run `groupNesting.browser.test.tsx`, then fold, drag and move a group that holds another.
