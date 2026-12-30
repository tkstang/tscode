---
title: "Space dots"
description: "The Space drop-down and dots: switching, styling, ordering and temporary Spaces."
---

# Space dots

It changes code from Spaces, sidebar attention, the new-thread picker, Space windows and Every Space. Edits in
upstream files are marked `custom: … (tkstang/space-dots)`. The open Space's name is a drop-down at the top of
the sidebar, and a row of dots above the footer switches Spaces. It adds temporary Spaces, and permanent ones
that take a thread group. Decisions live in the `t3-home-design` Meta (`dec_…` below).

**Why.** Spaces keep Thomas organized and focused, but each was a pill at the top of the sidebar.
They expected to add more, some only for the length of a project, and the pills would have cluttered
the top (2026-12-22). They also wanted Arc-like dots at the bottom for quick switching.

**What was dropped on the way** (2026-12-22 and 23):

- Pills with a More menu, and pills together with dots. With Needs you from all Spaces on, a pill's
  badge repeats what the sidebar already shows, and one indigo dot is enough to point at a Space
  (dec_qzvswoz2dmdx, which replaced dec_5es3ilhmuiud).
- Icons for every Space at the bottom (dec_lyettn2cgxfb).
- Larger dots for Spaces that need input. Color alone is visible enough (dec_53sicg3z3ris).
- Switching the rule for temporary Spaces' dots by itself at some number of Spaces: too much code for
  now (dec_mb35ecij43j5).

Dots don't replace **Needs you from all Spaces**. That switch is there to answer every waiting thread
without changing Spaces, not only to know about them (dec_onktgfl3kqpn).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `t3-home-design` with `replaces` and
> update this page in the same change.

## Behavior

**Drop-down** (dec_qzvswoz2dmdx). Lists All, the permanent Spaces, Automations, then Temporary, each
with its count of threads in Needs you; ⋯ opens that Space's options. Below: New Space…, Save
project filter as Space… (while there is a filter to save), Add Unspaced (while there is none),
Manage Spaces…, Needs you from all Spaces, Blocked from all Spaces (while blocked threads are
shown), and Dots. A Space's options hold its name, icon, color, Open in new window (desktop), Move
left and right, Save filter into this Space (while the filter is Custom) and Remove Space…, which
asks first. A temporary Space's also have Keep a dot and Make permanent. The swipe switch is on the
Dots page. The Sort and fold and Filters buttons stay beside the name, which also shows Custom, No
projects and the narrowed mark.

**Dots** (dec_53sicg3z3ris, after super.engineering's: dec_pjrcspc3be7u). Every dot is the same small
gray one, indigo while its Space has a thread in Needs you: a question, an approval or a blocked
thread. The open Space sits in a box, is never indigo, since its list already shows what waits, and
shows its icon or color. It is only slightly larger than a dot, and every dot keeps the same room, so
opening a Space moves none of them; in the first build the row shifted on every click
(dec_5iy353qeoc2d). A temporary Space's dot coming or going still re-centers the row. Pointing
at or focusing a dot shows that Space's icon or color and "name · N need you"; right-click (or
Shift+F10) opens its options. All and Automations have none, so they open the list. Automations is
a dot with its clock icon, which replaces its icon pill (dec_gnliojio45ax). Swipes and Ctrl+Alt keys
follow the dots shown, so a temporary Space without a dot is skipped.

A [snoozed Space](snooze-space.md) keeps a gray dot even when open. Its tooltip and accessible name include the deadline. Both ways into its options offer Snooze Space or Wake.

**Reordering** (dec_22nt4j76kxcl). Drag a dot to move its Space; Escape puts it back.
Permanent and temporary Spaces keep to their own part of the row, and All and Automations stay put.
Move left and Move right in a Space's options do the same from the keyboard.

**Icons.** Eight emoji are one click away. **More icons…** opens T3's project icon picker: every
Lucide icon, any emoji, or one or two letters. Thomas found the eight too few (dec_fh2nptat3wdr).

**Dot settings** (dec_mb35ecij43j5), in the drop-down and Settings → Spaces. The open Space: "Its
icon or color" (default) or "Plain dot"; Thomas wanted to swap between them in use. Temporary
Spaces: "Dot when open or needs you" (default) or "Always a dot"; **Keep a dot** in a temporary
Space's options does the latter for one Space. Thomas went back and forth on giving temporary Spaces
dots; the default keeps one that waits from being missed (dec_ktlh4rzb2grd).

**+ menu** (dec_5n5wck3xwlcf), at the far right of the row. New Space… and New temporary Space… make
an empty one and open its options with the name selected. New Space from a group and New temporary
Space from a group offer the open Space's groups; with groups selected it names those instead
([bulk-send.md](bulk-send.md)). A group's own menu has both too. The new Space opens.

**Temporary shows, permanent takes** (dec_7hct5vpd4a5y).

- A temporary Space shows its groups and claims nothing. Unspaced, the order of rows from other
  Spaces and "Lands in" all ignore it.
- A permanent Space made from a group takes it, as Make permanent does for all of a temporary
  Space's groups. The group stops listing in the other permanent Spaces, also in one that lists its
  project. A notice offers Undo.
- Add to Space still only adds, and nothing that existed before changes. A taken group or one of
  its threads added to another Space by itself lists in both.
- Removing the owner, or taking the group out of it, lists the group where it was before. If a
  second Space took it from the first, removing the second gives it back to the first.
- A Space that loses threads this way checks its rows one by one, so its Settled section reads
  **Settled (loaded)**, as it does for a Space with groups.

Agent calls, not decided by Thomas: a Space without a color gets the least used one; a single thread
listed in a Space by itself stays there when its group is taken; New Space from group left the
group's Add to Space submenu, because the item beside it now moves the group.

## How it is stored

Icons, colors, taken groups, temporary Spaces and the dot settings are in
`t3code:custom:space-dots:v1`, by Space id. Older builds drop fields they don't know from
`t3code:custom:sidebar-spaces:v1` when they next write it, so nothing new goes there. The one
exception is `blockedEverySpace` (see every-space.md): an older build only turns that switch off.

Temporary Spaces are stored whole in the new key, not as a flag on a Space in the old one. An older
build would list a flagged Space as permanent and let it claim its groups; this way it never sees
them, and they are back, still temporary, when this build returns. Their ids (`temporary:<uuid>`)
can't match one an older build makes from a name. If a temporary Space was open at the rollback, the
older build starts on Custom or All.

`joinStoredSpaces` reconciles the two keys on load: a Space an older build removed gives back the
groups it took. In memory both are one list of Spaces, and `settleTakes` runs after every edit that
can end a take.

A take records the projects that held the group's threads (`projectRefs`). Older settled threads may
not be loaded, and without it the losing Space's Settled total would count them.

## Traps

- `SidebarSpaceBar` owns Space selection, the held Space's key sync and the swipe listeners. It draws
  the dots through a portal into a slot above the footer (`dotsSlot`), so those mount once. Two
  mounts would step two Spaces per swipe.
- A Space window renders neither the bar nor the slot.
- Another window's change arrives as one `storage` event per key. The store must not write while it
  takes one over, or it would store half of the change.

## Updating T3

Upstream file it edits beyond the fork's own hunks:
`Sidebar.tsx` (the slot's state, the `dotsSlot` prop and the slot before the footer).
`settingsSearch.ts` gains one entry.

Checks after a T3 update:

- Clicking through the permanent dots moves none of them.
- One swipe over the sidebar, dots included, moves one dot; Ctrl+Alt+0–9 picks them in order.
- New Space from a group: the group leaves its old Space, Undo brings it back, and so does removing
  the new Space.
- A temporary Space's dot goes when you leave it, unless something in it needs you.
- A Space window has no dots.

## Known gaps

- The + menu knows only groups with a loaded thread, as the rest of Spaces does.

## Key files

Under `apps/web/src/components/sidebar/spaces/`: `spaceDots.logic.ts` (takes, dots shown, storage
format), `spaceActions.ts` (make, open, remove), `SidebarSpaceBar.tsx`, `SpaceMenu.tsx`,
`SpaceDots.tsx`, `SpaceFace.tsx`, `SpaceIconDialog.tsx`, `SpaceDotSettings.tsx`, and
`spaceMembership` in `sidebarSpaces.logic.ts`.
