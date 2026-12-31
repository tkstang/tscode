---
title: "Sorting and folding the sidebar"
description: "Orders for the list and the Inbox, a list without groups, and folding every group at once."
---

# Sorting and folding the sidebar

Its button sits in the Space bar and takes two items from bulk send. Edits in upstream files are marked
`custom: … (tkstang/sidebar-sort)`. Decisions live in the `t3-home-design` Meta (`dec_…` below).

**Why.** The sidebar had one order, arranged by hand, and groups folded one at a time. Thomas saw
sorting and expand or collapse all in super.engineering and wanted both, with our groups in place of
its projects (2026-12-23). Which orders to offer was the agent's design; Thomas approved it in the
mockup the same day.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `t3-home-design` with `replaces` and
> update this page in the same change.

## Behavior

The **Sort and fold** button sits beside Filters (dec_j4uqo5idpwng).

A user can quiet the list without changing filters or losing counts (dec_arc3iqs3crlx in `tscode`). Make the whole section heading clickable. Keep an open heading plain and show a right-pointing chevron only when closed. Keep keyboard focus and shortcuts on visible rows. A thread can still have another visible copy, including a [superpin](superpin.md). Section choices stay on this device.

Across sidebar views, Shift-click a fold control to fold or open everything under it
(dec_4p25x3qgoflo). A regular click leaves child folds alone. In Snoozed and Settled this affects
the groups in that section, even if the same group appears elsewhere. In a project folder it also
resets **Show more** when folding and reveals the full folder when opening. On a thread, use the
arrow to fold. Shift-click the title to select a range.

- **Sort threads by** Agent's last message, Your last message, Name or Your own order.
- **Sort groups by** Recent activity, Name or Your own order.
- **Sort Needs you by** Latest sent first, the default, or Quickest first. Thomas asked for both on 2026-12-28.
- **Show groups**, on by default. Off lists every thread by itself, as T3 does without groups
  ([below](#a-list-without-groups)).
- **Collapse all groups** and **Expand all groups**. Bulk send first put them in the Filters menu.
- **Nest started threads**, and **Collapse** and **Expand all nested threads**, are in this menu too
  ([thread-nesting.md](thread-nesting.md)).

Your own order is the default for threads and groups and is exactly the order the sidebar had before.

- The choice orders the main list, which is every open thread not in another section, and the
  threads inside its groups. Groups stay above ungrouped threads.
- **Other sections keep their order.** Working lists the latest send first (dec_okkmikt65lmi of the `tscode` Meta), and
  Needs you has its own choice. Quickest first there is the Inbox's order without its headings: questions and approvals,
  then by the time a thread's first need takes, then those that give none. Pinned is arranged by hand, Snoozed lists the
  next to wake and Settled pages by when a thread settled.
- **Agent's last message** goes by when the agent last finished, since T3 sends no time for the message itself. A
  scheduled check that ended without a reply counts from the result before it, or from the thread's creation if there was none. A thread at its first work
  counts from its start. It never moves while an agent writes. It replaced Recent activity for threads (dec_zapobhrg77ov), which
  also counted his own messages and silent checks.
- **Recent activity**, for groups, moves a group when a message is sent or a run starts or ends in one of its threads.
  It counts those that are away in Working or Needs you, so the group keeps its place while one of them works.
- Turning Show groups on or off clears the selection, since a selected thread can fold out of sight.
- **Your last message** puts threads you never wrote in last.
- **Dragging to reorder is off** in every section unless threads and groups are both in Your own order, and the menu says
  so. Dragging a thread out to the composer still works.
- Jump keys, next and previous thread, and Shift-click ranges follow the order shown.
- The [sidebar Inbox](sidebar-inbox.md) has an order of its own, with the same choices and Quickest first.
- The choice is stored per device and also applies to Space windows, which have no button.

Agent calls, not decided by Thomas: Pinned keeps its hand-made order in every mode; dropping on a
group, on Pinned or on Settled is off with reordering, because the first two write an order key too;
with project folders on, the choice sorts the threads in each folder and the group choice does
nothing.

## A list without groups

Thomas asked for it on 2026-12-27, for the phone first (dec_zapobhrg77ov): sometimes he wants the regular list, with
no groupings. **Show groups** off gives the sections copies of the threads that have no group (`withoutGroup`), as the
Metas view gives them stand-in groups. Everything that draws a group then has nothing to draw, in Pinned, Snoozed and
Settled too.

- Only the list changes. A thread keeps its group on the server, and its menu still says so. `realThread` in
  `Sidebar.tsx` finds the real one, and anything new that reads a row's group to act on it must use that.
- Several pinned threads of one group lose their heading in [Pinned](pinned-only.md) too.
- Started threads still nest under their parent, also one in another group. **Nest started threads** has its own switch.
- Dragging to reorder is off, because the places in this list would write order keys that move the threads in their
  groups. The order of the groups has no effect and leaves the menu.
- The Metas view by group keeps its groups, since they are the view.

## How it works

- `sortSidebarThreads` reorders the Active section after `partitionThreadList` has run, so the
  partition, its `sortSections` cache and other clients are untouched, and Your own order returns
  the same array.
- A drop turns the places around it into order keys that sync to every device. In another order
  those places are not the user's, so `Sidebar.tsx` treats every drag as one that only leaves the
  list, as it already does for project folders.
- The rules are in `packages/tscode-shared/src/mobileSpaces/listOrder.ts`, for the phone too.
- Stored in localStorage under `t3code:custom:sidebar-sort:v1`, read field by field.

## Updating T3

Upstream file it edits: `Sidebar.tsx`.

Checks after a T3 update:

- Choose Name, then drag a row within the list: it stays where it was, and after switching back to
  Your own order nothing has moved.
- Choose Agent's last message and let a thread stream: the rows hold still until its run ends.

## Ports

The iPhone, in its filters, without an order for groups ([phone-list.md](phone-list.md)).

## Key files

`listOrder.ts` (the orders, the plain copies) with `listOrder.test.ts`. Under
`apps/web/src/components/sidebar/sort/`: `sidebarSortStore.ts` (the stored choice), `SidebarSortMenu.tsx`.
`Sidebar.search.browser.test.tsx` hides the groups in the real sidebar.
