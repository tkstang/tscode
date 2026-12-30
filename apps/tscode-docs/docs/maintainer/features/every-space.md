---
title: "Every Space"
description: "Switches that bring other Spaces' waiting, blocked or working threads into the open one."
---

# Every Space

Code is marked `tkstang/every-space`. Decisions live in the `tscode` Meta (`dec_…` IDs below); read them
with `metas orient tscode --part decisions`.

Three switches let a Space's Needs you and Working sections also list threads from other Spaces.
Thomas asked on 2026-12-18 for waiting threads to show in every Space, not only the ones they belong
in. It is for answering every waiting thread without switching Spaces, not only for knowing about
them, so the indigo dots don't replace it (dec_onktgfl3kqpn, in the `t3-home-design` Meta).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `tscode` with `replaces` and
> update this page in the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                 | Decision                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| Three switches, **Needs you from all Spaces**, **Blocked from all Spaces** and **Working from all Spaces**, all off by default. They sit in the sidebar's Filters menu under **Every Space** and in Settings → TS Code → Sidebar. Any of them lights the Filters dot.                                                                                                                                                    | dec_6yiyupqd5vd2                   |
| Blocked has its own switch because Thomas may want every Space's real requests without its blocked threads, which were overwhelming at first: many old threads qualify ([reply-asks.md](reply-asks.md)). While **Show blocked in Needs you** is off, this switch is hidden in the menus and disabled in Settings.                                                                                                        | dec_yaygzmsxodlc                   |
| With a switch on, that section lists the held Space's rows first, then the rows other Spaces list in the same section, under one **Other Spaces** label. Those rows are grouped by the first Space (in Space order) that lists them, rows in no Space last, newest send first within each. Thomas chose the one label over a heading per Space after trying it. Rows look like any other row and don't name their Space. | dec_dhgvtqylbfpd, dec_6yiyupqd5vd2 |
| Opening a row from another Space keeps the held Space. Thomas considered jumping to the row's Space and dropped it, since a thread can be in several.                                                                                                                                                                                                                                                                    | Thomas, 2026-12-23                 |
| The filters still apply: hidden rules, hidden projects and threads, and the Automations Space (it still lists only automations). Search is unchanged.                                                                                                                                                                                                                                                                    | dec_6yiyupqd5vd2                   |
| Applies in Space windows too. Not in the folder layout, which has no Needs you or Working.                                                                                                                                                                                                                                                                                                                               | agent call                         |
| A row from another Space can't be dragged, and the open thread a Space leaves out stays in its own visitor slot instead of listing twice.                                                                                                                                                                                                                                                                                | agent call                         |

**Needs you from all Spaces** and **Blocked from all Spaces** are also in the Space drop-down, on the
same stored value ([space-dots.md](space-dots.md)). A temporary Space never ranks a row from another Space.

A [Space snooze](snooze-space.md) also holds requests and Blocked across these switches. Working still lists as usual.

## How it works

`useSidebarThreads` in `Sidebar.tsx` partitions the held Space as before, then appends rows
from the every-Space partition the status strip already computes (`appendEverySpaceRows` in
`sidebarSpaces.logic.ts`). It skips rows the held Space lists in any section and rows the
filters hide (`filteredInSpace` from `useSidebarInboxThreads`). The list puts the
`needs-input-elsewhere` or `working-elsewhere` marker before the first such row. The
switches are stored with the other filters under `t3code:custom:sidebar-spaces:v1`.

## Known gaps

- With the held Space narrowed from the header dropdown, its narrowed-out rows list under
  Other Spaces, ahead of other Spaces' rows.
- The storage field and the row markers still say `needsInput`, the section's old name.
- A handoff source the held Space lists can show alongside its continuation from another
  Space when the continuation needs input or works.
