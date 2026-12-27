---
title: "Metas in the sidebar"
description: "A sidebar view of the threads that lead, help or were started by a Meta, by Meta or in their groups."
---

# Metas in the sidebar

Edits in upstream files are marked `custom: … (tkstang/metas-view)`. Decisions are in the `custom-t3` Meta.

**Why.** Metas keep the records of longer work, and most are led by a T3 thread. With dozens open, those
threads were scattered over groups and Spaces. On 2026-12-27 Thomas asked for a view like Captains with only the
threads that belong to Metas (dec_l5grmzqer3hc), tried a clickable sketch and approved building it
(dec_qt2u2htjjv77).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When he agrees, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

- **The boxes button** sits after the captain's hat once Metas is connected in Settings. Its dot counts
  threads of Metas that need the user in any Space, as the hat's does for captains.
- **A thread belongs to a Meta** when it leads it, contributes to it, or was started by one that does, also
  through other threads. A started thread that has a Meta of its own belongs to that one only.
- **By Meta** lists areas, projects, missions and portfolios. A Meta with an open parent lists under it, and
  only the others make up the sections (dec_6bjwzlr6cwb2). Those with something waiting come first, then the
  latest activity, then Metas without a lead.
- **A Meta's row is its leading thread's row** under the Meta's name, so the mark answers, and settle, snooze
  and right-click work as usual. It keeps its project's own icon, as every thread row does (dec_43dx7ubi5ibu). A Meta is gray and opens Meta Details beside the open thread when nobody
  leads it, its thread isn't loaded, or the Space, the machine filter or Filters leave that thread out
  (**Hidden**).
- **Groups** is the ordinary thread list with only these threads, so groups, folding, dragging and sorting are
  the list's own.
- **"N started"** hides or shows the started threads in both. Under a Meta they have a dashed line. A Meta with
  nothing but started threads below it starts folded.
- **Spaces, the machine filter and Filters apply.** The view shares the list's Space, as Inbox does. A parent
  stays for a child in the Space. Metas without a thread show only in All.
- **One icon and color for Metas** (dec_aimluxqefbos): the shape of the project's icon, on the button, gray
  Metas, thread details, the panels and Settings. The color is `--metas` in `index.css`. It isn't the project's old purple,
  which was too close to the Vault's icon.

Agent calls, not decided by Thomas: a Meta with several parents lists once, under the most specific one. Settled
started threads stay out. Search in this view finds every thread. The arrangement and folds are kept per device.

## How it works

- `packages/tscode-shared/src/metasView.ts` decides who belongs and builds the tree. It has no web code, so
  the phone can use it.
- `useMetasView.ts` joins the [Metas reader's](metas-panels.md) index with T3's record of who started each
  thread, which [nested threads](thread-nesting.md) already reads and keeps. It asks only while the view is
  open, for open threads in every Space and the loaded threads between them and a Meta's. A link that
  runs through a thread this device hasn't loaded stays unknown. A thread placed under another by hand
  counts as started by it while that one is there.
- The index is read again each minute while the view shows. Before that, the button's count comes from the
  read that opening a thread makes. An outage keeps the last answer and says how old it is.
- Groups narrows `spaceReveal.includes`, the rule a held Space uses. That is why drags and counts need
  nothing extra. Hiding the started threads or changing the arrangement clears the selection.
- `CompactThreadRow.tsx` and `AttentionButton.tsx` are shared with [Captains](captains-list.md).

## Updating T3

Upstream files it edits: `Sidebar.tsx`, `SidebarChrome.tsx`, `SidebarThreadRow.tsx` (`leading` and `titleNote`), `RightPanelTabs.tsx`, `SettingsSidebarNav.tsx` and `index.css`.

Checks after a T3 update:

- Open the view, switch between By Meta and Groups, hide the started threads, pick a Space, then go back:
  the list is where it was.
- At the narrowest sidebar every footer button still shows whole, also beside an update. Usage and Wrapped
  give the fork's buttons their room there, and the command palette opens both.
