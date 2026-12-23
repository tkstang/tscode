# Nested threads

Branch `tkstang/thread-nesting-<nightly>`, cut from the finished `sidebar-sort`: it nests the list that
branch sorts, and its switch sits in that menu. Edits in upstream files are marked
`custom: … (tkstang/thread-nesting)`. Decided in dec_w37jibdi7tak and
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

- The starting thread's row gets an arrow and a count. A click shows the threads below it, indented.
  They are folded by default, and the choice is stored per device.
- **While folded, the count shows the most urgent state** of the threads it started, including those
  listed in Needs you or Working for now. A state equal to the row's own mark is not repeated.
- **The link is what the server recorded** (`launchedFrom`), never a guess from titles, groups or
  times. Threads started before 2026-12-22 have none and stay where they are.
- **Both must be listed in the same section and the same group** of the same Space. Otherwise the
  started thread keeps its own place, as it does while its parent is in Needs you or Working,
  snoozed or settled.
- Needs you stays flat, and a working thread follows the Working section, so a thread that waits
  or works leaves its parent and comes back after.
- **One level deep.** A thread started by a nested one lists under the topmost ancestor in its place.
- **The open thread always shows.** Its parent unfolds for it. Folding that parent, or collapsing the
  group, leaves the open thread's row and its parent.
- **Detach from …** (dec_wa25hzu35hw2) in a nested thread's menu lists it by itself on this device,
  with Undo. **Put back under …** reverses it. Moving the thread to another group takes it out of
  the nest too.
- A group's count still counts every thread in it. Settling a thread leaves the ones it started.
- Dragging a thread takes the rows shown under it along but orders only that thread. A nested row
  can be dragged out to the composer, not to another place.
- Jump keys, next and previous thread, and Shift-click ranges skip folded rows.
- **Nest started threads**, on by default, is in the Sort and fold menu and in Settings → Custom T3 →
  Sidebar.

Agent calls, not decided by Thomas: a pinned thread is never nested, since folding would hide what
was pinned; a thread whose direct parent is listed elsewhere still nests under an earlier ancestor;
project folders, Snoozed and Settled don't nest; dragging a thread to another group or section
leaves the ones it started behind.

## How it works

- Shells don't carry `launchedFrom`. For listed threads made by an agent over MCP, `launchLinks.ts`
  reads the thread's record once with `getThreadProjection` and `fields: []`, which the server
  answers from the thread row without runs or messages. The answer never changes, so it is kept for
  good, also when there is no link. Four reads run at once. One failure stops that machine's reads
  for a minute, then twice as long each time, up to an hour.
- `nestThreads` runs after the sections are made and sorted. It only moves threads next to their
  parent inside their own section, so everything that counts or groups the section still sees all
  of them.
- Nested rows are drawn inside their parent's list item and are not items of the sortable list. A
  drop reads its neighbours' order keys, and a nested row's key belongs to another place in the
  list. `pinnedRows` and `activeRows` in `Sidebar.tsx` are the sections as a drag sees them.
- `nestedDrop.logic.ts` covers what the drop planner can't see. When a group's only listed row is
  dragged, the first row nested under it joins the planner's list, hidden. It then keeps the
  group's place, and its pin, as the next member always has. A drop below a row uses that row's own
  key, not the one it stands in for.
- Nothing nests under a filtered thread that lists only because it is open.
- Stored in localStorage under `t3code:custom:thread-nesting:v1` and
  `t3code:custom:thread-launch-links:v1`.

## Base and upgrade

Port it after `sidebar-sort`. Upstream files it edits: `Sidebar.tsx`, `Sidebar.logic.ts`, `Sidebar.drag.ts`,
`SidebarThreadRow.tsx` and `SidebarThreadGroup.tsx`. If upstream adds `launchedFrom` to shells, read
it there and delete `launchLinks.ts`.

Upgrade checks in the combined app:

- Unfold a thread and drag it: its rows move with it, and only its own place changes.
- Open a nested thread, then collapse its group: the open row and its parent stay.
- Reload: no thread is read again.

## Ports

None yet.

## Key files

Under `apps/web/src/components/sidebar/nesting/`: `threadNesting.logic.ts` (the rules),
`useThreadNesting.ts` (the list and what is shown), `launchLinks.ts` (the reads),
`threadNestingStore.ts`, `ThreadNestButton.tsx`, `NestedRows.tsx`, `nestMenuActions.ts`. Tests:
`threadNesting.logic.test.ts`, which checks over many generated lists that no thread is lost or
listed twice.
