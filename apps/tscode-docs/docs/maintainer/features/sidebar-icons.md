---
title: "Sidebar icons"
description: "The order of the icons at the bottom of the sidebar and the More menu."
---

# Sidebar icons

Code is marked `tkstang/sidebar-icons`. Web and desktop only. Thomas asked for it on 2026-12-28.

**Why.** The row at the bottom had grown to ten icons. Thomas wanted his own order, and the ones he seldom uses in a
menu: "I would never really wanna hide any. It would just be like collapse into more".

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision and update this page in the same change.

## The icons

- **Settings → TS Code → Sidebar → Sidebar icons** lists every icon in order, with a "More menu" line in the list. Drag
  one to move it, by its handle or with the arrow keys on the handle. What is under the line is in More. The button on each row moves it
  to the end of the other side. The arrow in the heading resets the list.
- **Nothing is in More at first,** and [Automations](automations-page.md) follows Inbox. There is no More button while
  nothing in it can show.
- **More is the last icon.** Its entries do what their icons do, with the same count or dot, and a check mark while their
  view is open or voice is on. More has a dot in the color of the first entry with a mark, and its accessible name lists
  the entries with one.
- **There is no way to hide an icon here.** T3's own Navigation entries setting still hides Pull requests, Issues and
  Usage, and their rows say so. An icon that can't show now, such as [Superpins](superpin.md) without a superpin, keeps its place and
  says why.
- **At the narrowest widths** (a footer of 14.5rem or less) the default row closes the gaps between icons.
  Once something is in More, the last icons of the bar move to the top of More until at most eight buttons remain. While More isn't used,
  Usage (only with Metas) and Wrapped still disappear there, as before, and the command palette opens both. Settings doesn't
  note that, since it depends on the width alone.
- The update button, the undo notice and the host-pressure warning are not part of the order. Neither is Back.
- The order is kept per device. An icon this version doesn't know is dropped. A new one joins the bar after the
  nearest icon before it in the default order that is still there. It never starts in More, so it gets noticed.

## How it works

- `components/sidebar/icons/SidebarIcons.tsx`: a `SidebarIcon` is data as well as a button. `SidebarIconRow` reads the props
  of its `SidebarIcon` children, so an icon must be one directly, not a component that returns one. Any other child is
  drawn after them. An icon that a T3 update adds therefore shows, and can be arranged once it has an ID.
- `sidebarIcons.logic.ts` holds the order's rules and has no web code, so the phone could share it.
- `sidebarIconsStore.ts` keeps the order in `tscode:sidebar-icons:v1`. The row reports which icons it has, for Settings.
- Inbox, Captains, Metas and Superpins come from `Sidebar.tsx` as elements made by `inboxIcon` and `attentionIcon`. They are functions
  for the reason above. `useVoiceModeIcon` reads voice's state as text, so captions don't render the footer.
- The arrow keys move an icon directly. Settings is a dialog that keeps arrow keys from dnd-kit's keyboard dragging, so test
  the list inside it.

## Updating T3

Upstream files it edits: `SidebarChrome.tsx`, `Sidebar.tsx`, `settingsSearch.ts` and
`SidebarUpdatePill.browser.test.tsx`. T3's `SidebarUtilityItem` is gone from `SidebarChrome.tsx`. Carry a change
to it over to `SidebarIcon`.

Checks after a T3 update:

- A new icon in T3's row has a place in `SIDEBAR_ICON_IDS` and a name in `SidebarIconsSection.tsx`.
- Move Captains and Inbox to More while a thread waits: More has a dot, and both open and close from it.
- Put one icon in More and drag the sidebar to its narrowest: the last icons are in More, also beside an update.
- At phone width, an entry that opens a page closes the sidebar.
