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
> Thomas. When they agree, record the decision in the `tscode` Meta and update this page in the same change.

## Behavior

- **Two levels.** A group's **Organize** submenu has **Put inside** and **Take out of …**, both with Undo. A group that holds groups
  can't go inside another.
- **Organize → New subgroup…** in a group's menu makes a group inside it (dec_3kfppeprh5ss in `tscode`, 2026-12-28). A group is only the
  threads in it, so it asks for a name and which threads go in, and leaves at least one in the outer group, or that one
  would be gone. Settled threads aren't offered. Selected threads of one group have it too, and are picked already; the
  open thread, which joins a selection by itself, doesn't count when it isn't in that group. Undo moves them back. An inner group has no such item.
- **Any group can go inside one with pinned threads** (dec_cwx6ss76zh6q, 2026-12-26). Thomas couldn't put one inside a group whose threads he
  had pinned. Pins make no difference: [Pinned](pinned-only.md) and the main list each nest the groups they list.
- **Hold a dragged heading over another group** for half a second and it goes inside when let go, as threads nest
  (dec_ydsgqv2b62lt). The other group's heading lights up and the drag says "Put inside …". A row or an inner heading
  means the group around it. Groups that **Put inside** wouldn't offer never light up; the drag says why when the group holds groups itself. Moving on makes it a plain drag again.
- **Drag an inner heading out of its outer group** to take it out, or hold it over another group to move it there. Taken out,
  it goes to its own place and not to where it was dropped, as a thread dragged out of its nest does. All of these have
  Undo, and Escape cancels the drag.
- **Drop a thread on an inner group,** its heading or one of its threads, to move it there. The heading lights up and the drag
  says "Move to …". It needs no hold, as for any other group: held over a thread, it nests under that one, unless it
  is pinned. A thread of an inner group is dragged to another group the same way, also to the one around it. It keeps its
  order key, as with **Move to group**, and has Undo. Thomas couldn't drag a pinned thread into Models
  (2026-12-26). In the main list a pinned thread loses its pin, as with any other drop there.
  This works with **Nest started threads** off too.
- **An inner group lists under its outer heading, above that group's own threads,** with a smaller, grayer heading.
- **Folding the outer group folds the inner ones with it** and leaves each one's own fold alone. The folded heading
  counts all their threads and shows the most urgent state among them.
- **Shift-click on a heading folds everything under it:** inner groups and the threads nested under its threads.
  Shift-click on a folded one unfolds them all (dec_2ai3oiizcthc). On a thread, Shift-click still selects a range.
- **While all of the outer group's threads are in Needs you or Working,** its heading stays, so the inner group doesn't
  jump out and back.
- **An outer group with no threads of its own to list still has its heading,** with its inner groups inside
  (Thomas, 2026-12-28: subgroups should nest "the same way as parent threads"). Before, each inner group then listed by
  itself as "Outer › Inner", for example once the outer group's own threads were settled. This also holds in a Space that lists only the
  inner group. That heading moves and drags like any other: the inner groups' threads stand in as its rows. A thread dropped on it
  joins the outer group, with "Move to …" as on an inner one.
- **"Outer › Inner" is left for Snoozed and Settled,** which don't nest groups. While none of the outer group's threads
  are loaded, its name isn't known, so the inner one lists by its own name alone.
- **A new subgroup joins every Space that lists its outer group,** or its threads would leave those Spaces. **Put inside** changes no Space.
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
- The Mac and iPhone share `nestGroups` and `pinnedHeadings` in `packages/client-runtime/src/state/groupNesting.ts`.
  On the Mac, `useGroupNesting.ts` adds nesting to the outlines of `useSidebarOutlines`. Both edit links by
  the rules in `packages/tscode-shared/src/mobileSpaces/groupLinks.ts`.
- `nestDrop.ts` watches heading drags too. A lifted group moves others aside by its whole height, so the group in sight under
  the heading is the target, and the one dnd-kit has the drag over counts only above the gap. `outerChoices` decides both what
  the menu offers and what lights up.
- `createSubgroup` sets the link before it moves the threads, so the new group never lists on its own meanwhile. It checks the stored
  links and the threads again first: a list by project draws no links, and a third level would end the outer one.
- A thread's drop on an inner group is no drop of the list either, for the same reason. `joins` in `Sidebar.tsx` names the group,
  and `nestDrop.ts` takes the release before dnd-kit does. The drag still sorts and scrolls while a heading is lit, or a long
  inner group at the edge would stop the list. What lights up follows the pointer and the scrolling, and the badge for the
  sorting's own drop is hidden meanwhile.
- An inner heading's drag never sorts, like a nested thread's, so it can't land at the place of the drop: the list knows no
  place for it until it is out. The list still scrolls at its edges, with dnd-kit's own scrolling: `moveThreadContextDrag` leaves
  the moves of a heading on its way out unclaimed, and `scrollsUnsorted` keeps the scrolling on. It is off during a hold.
- A heading dragged from the main list normally stops below Pinned. It goes on when a group with a heading there would take it.
- Moving an inner group plans a drop among its siblings alone, with the planner a drag uses. There the siblings' own rows
  stand in for threads that are away in Working. In a top-level move they must not: they hold no place in that list.
- **An outer heading whose own threads are all in Needs you or Working takes no drops of the sorting** (a thread of an inner
  group can still join it) and is no neighbor for a move. It has no row to place anything beside.
- One with no threads of its own in its section is in `standing`, with the threads of its inner groups. `dropItems` lists those as its
  rows, `activeRows` has them, and `planGroupDrop` writes their order keys. The threads themselves still never sort.
  The first of them holds the heading's place, so a Move up or down that gives it another first inner group writes all of theirs, at
  that place. Else the heading would jump to where the new first one stands. Any other move writes only the moved group. Inner groups that the Space leaves out keep their keys.
- A dissolved group's link stays stored, since its threads may only be on a machine that is offline. The menu looks past links
  of groups that aren't loaded, and `withGroupLink` ends those that would make a third level.

## Known gaps

- Dragging doesn't reorder inner groups, and one dragged out lands in its own place. Use **Move up** and **Move down**.
- A thread in an inner group can't be reordered by dragging, or dragged out of all groups: use **Remove from group**.
- Several selected threads can't be dropped on an inner group: use **Move to group**.
- A group whose first thread moves away stands where its next one does, as with **Move to group**.

## Ports

The iPhone and [another Mac](follow-spaces.md) can follow the links published [beside Spaces](mobile-spaces.md).
The phone reads `/groups` alongside `/superpins` using the same connection. Each keeps its own
last good answer for offline starts. A publisher that returns 404 for `/groups` clears the links.

- With a write token, **Organize** on a Pinned or Active heading can change nesting. Both clients
  use the two-level checks in `tscode-shared/src/mobileSpaces/groupLinks.ts`. Recheck the parent on a
  fresh copy before moving. At 200 links, take one out before adding another. **Put inside** unfolds the destination.
- **New subgroup** saves the link, then lists the new group in the outer group’s Spaces, then moves
  the picked threads with their expected old groups. Undo targets only confirmed moves. If a move
  or its Undo goes unanswered, keep the link and Space entries, even if no member appears locally.
  After refusals or a successful Undo, clean up only while every target is loaded and the group is empty.
- Tap headings to fold them. Pinned and Active fold independently.
  A folded heading keeps the open thread and its heading visible. Its count and status include the inner groups.
  Its menu acts only on its own group.
- In a section with nested headings, **Move up**, **Move down** and **Arrange threads** can move an ungrouped
  thread between ungrouped neighbors or at an end beside one. The phone checks the whole section across Spaces.
  It refuses moves that would rewrite other keys or create a nested heading. A grouped pin can still return to its
  group without changing its place.
- **By Meta** keeps its flat groups. The Nitro client keeps T3's own list.

## Updating T3

`Sidebar.tsx` has the most edits: the list items, the drawing loop and the drop code, which is split so the menu can plan a
move without a drag. `SidebarThreadGroup.tsx` wraps its heading in one more element, which is `display: contents` for a group with
nothing inside. After an update, run `groupNesting.browser.test.tsx`, then:

- Fold, drag and move a group that holds another, also after settling all of the outer group's own threads.
- Hold a group from the main list over one with a heading in Pinned: it lights up, and lists inside that one in the main list. Drag it back out.
- Drop a pinned thread on an inner group, and drag one of its threads to the outer group.
- Drag an inner heading to the bottom edge of a long list: it scrolls, also while the drag says "Take out of …".
- Hold a tall group over a short one, going up and going down: the lit heading is the one in sight under the drag, and
  the dragged heading stays visible in its place.
