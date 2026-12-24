# Sorting and folding the sidebar

Branch `tkstang/sidebar-sort-<nightly>`, cut from the combined `tkstang/custom-<nightly>` because its
button sits in the Space bar and takes two items from bulk send. Edits in upstream files are marked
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

- **Sort threads by** Recent activity, Your last message, Name or Your own order.
- **Sort groups by** Recent activity, Name or Your own order.
- **Collapse all groups** and **Expand all groups**. Bulk send first put them in the Filters menu.
- **Nest started threads**, and **Collapse** and **Expand all nested threads**, are in this menu too
  ([thread-nesting.md](thread-nesting.md)).

Your own order is the default for both and is exactly the order the sidebar had before.

- The choice orders the main list, which is every open thread not in another section, and the
  threads inside its groups. Groups stay above ungrouped threads.
- **Other sections keep their order.** Needs you and Working list the latest send first (for
  Working, dec_okkmikt65lmi of the `custom-t3` Meta). Pinned is arranged by hand, Snoozed lists the
  next to wake and Settled pages by when a thread settled.
- **Recent activity** moves a thread when a message is sent or a run starts or ends, not while an
  agent writes. A group counts its threads that are away in Working or Needs you, so it keeps its
  place while one of them works.
- **Your last message** puts threads you never wrote in last.
- **Dragging to reorder is off** in every section unless both are Your own order, and the menu says
  so. Dragging a thread out to the composer still works.
- Jump keys, next and previous thread, and Shift-click ranges follow the order shown.
- The choice is stored per device and also applies to Space windows, which have no button.

Agent calls, not decided by Thomas: Pinned keeps its hand-made order in every mode; dropping on a
group, on Pinned or on Settled is off with reordering, because the first two write an order key too;
with project folders on, the choice sorts the threads in each folder and the group choice does
nothing.

## How it works

- `sortSidebarThreads` reorders the Active section after `partitionThreadList` has run, so the
  partition, its `sortSections` cache and other clients are untouched, and Your own order returns
  the same array.
- A drop turns the places around it into order keys that sync to every device. In another order
  those places are not the user's, so `Sidebar.tsx` treats every drag as one that only leaves the
  list, as it already does for project folders.
- Stored in localStorage under `t3code:custom:sidebar-sort:v1`, read field by field.

## Base and upgrade

Port it after `captains-list`. Upstream file it edits: `Sidebar.tsx`.

Upgrade checks in the combined app:

- Choose Name, then drag a row within the list: it stays where it was, and after switching back to
  Your own order nothing has moved.
- Choose Recent activity and let a thread stream: the rows hold still until its run ends.

## Ports

None yet.

## Key files

Under `apps/web/src/components/sidebar/sort/`: `sidebarSort.logic.ts` (the orders),
`sidebarSortStore.ts` (the stored choice), `SidebarSortMenu.tsx`. Tests: `sidebarSort.logic.test.ts`.
