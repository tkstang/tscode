---
title: "Captains"
description: "The hat in the footer that lists coordinating threads with their reports."
---

# Captains

It builds on Spaces, space dots, sidebar calm, sidebar answer and Home's Overview. Edits in upstream
files are marked `custom: … (tkstang/captains-list)`. A hat in the sidebar's footer lists the
threads that coordinate other threads. The phone lists them under **More**. Decisions live in the `t3-home-design`
Meta.

**Why.** Thomas runs a captain thread that coordinates others, expects to have more of them and wanted
one place for them. The old list had none: a captain was a row among the others in its Space. Thomas
first asked to explore a dedicated Space for captains (2026-12-22), then preferred a sidebar view
opened from the footer like Home (dec_uiz2cztxn3hv). After trying both in the mockup, they found the
hat sufficient and dropped the Space (2026-12-23, dec_j6h7p3nvhi7g, which replaced
dec_fxlgnlow7v3j). A strip of captains in every Space was not taken either.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

A captain is a thread whose title starts with `[Capt]` or `[Captain]`, in any letter case. Captains have their own
sidebar view, opened from the hat (dec_uiz2cztxn3hv). There is no Captains Space and no section for
them, and they stay in their usual places in the list (dec_j6h7p3nvhi7g).

- **The hat** sits after the [Inbox](sidebar-inbox.md) tray, before the [Metas](metas-view.md) button, unless you [arranged the icons](sidebar-icons.md), and says how many captains need you and how many need approval. Its
  mark is indigo when one has a question or is Blocked on a reply, amber when approvals are all that
  wait. It is hidden while no thread is a captain, unless the Captains view is open, and always in a Space window.
- **A click swaps the list for Captains.** A second click, "‹ Captains" in the Space drop-down's
  place, or Escape with the focus in the sidebar brings the list back where it was scrolled. Picking
  a Space or changing the project filter opens that list instead. No dot reads as open meanwhile.
  The view is never stored, so a reload shows the list.
- **It lists captains of every Space and machine**, those waiting on the user first, then the latest
  activity. Settled and archived ones, those the Filters hide, and machines unticked in the
  environment filter are left out. Snoozed ones are listed, but their questions don't count.
- **Each captain** has its Space's color on the hat, its title without that mark, its machine, its
  status mark and the first line or two of its latest finished reply, without headings, tables and
  code. The title opens the thread. The mark answers in place or marks read, as in the list.
- **Expanding one** shows when its latest report is from and lists the threads that report links to, as
  one-line rows: those that wait on the user first, then in the report's order. The rows' marks and
  that order are live, but which threads list changes only with a new report, so its time shows. The first captain
  starts expanded. A reply without links says "No threads in the latest report". Nothing else is used
  to guess which threads belong to a captain.
- **The status line with the totals of every Space hides in this view,** where it read as a wrong count
  of the list below it. Thomas found both confusing and chose these changes on 2026-12-24
  (dec_eitxcqyrscqi in `tscode`).
- **Keep it small.** T3 is working on its own coordinator, so Captains gets small, reversible changes only,
  and no state of its own about who works for whom (dec_tj3hjob67ubh in `tscode`).

Agent calls, not decided by Thomas: a captain's link to itself is left out; a linked thread that is
archived or not loaded shows as a plain link; these rows have no Rename, drag or multi-select, as
search results don't; a temporary Space never colors a hat.

## How it works

- `sidebarViewStore.ts` holds the active view and where the lists were scrolled. The hat, the
  Space bar and `Sidebar.tsx` read it separately. The footer gets the hat as an element made from
  two counts, so it renders again only when a count changes.
- Captains and their waits come from the sidebar's own sections across every Space
  (`partitionEverySpace`), so the hat agrees with Needs you and adds no subscriptions.
- `mobileSpaces/latestThreadReply.ts` in `@tscode/shared` holds the request Overview already made. It runs only while
  a reader is on screen: once per captain, and again when that captain's latest run changes.
- Escape goes through `shortcuts/dispatcher.ts`, which hears it before the open chat. With a
  listener of its own, Escape stopped the open thread's run instead of leaving the view.
- The jump and next/previous thread keys do nothing here: the rows they follow are covered.
- Opening a row here counts as having seen it in the sidebar. Without that, going back would scroll
  to the thread, or widen the project filter to show it.

## Known gaps

- On the phone, open a linked thread to answer it. Its status in the report is read-only.
- While voice mode runs, Escape ends the voice session instead of closing Captains
  ([one-build.md](one-build.md)).

## Updating T3

Upstream files it edits: `Sidebar.tsx`,
`SidebarChrome.tsx` (the footer's hat) and `SidebarThreadRow.tsx` (the read toggle moved to
`calm/rowRead.ts`, which captains share).

Checks after a T3 update:

- At the narrowest sidebar, every footer button shows whole, also beside an update. The hat narrows
  the row's buttons for that. Undo with an update beside it still has no room
  there, as before the hat; its shortcut works.
- Scroll the list, open Captains, open a linked thread, go back: the list is where it was.

## Ports

- On iPhone, **More › Captains** shows the same reports. Tap a preview to expand it and a title to open its chat.
  The phone uses the Inbox’s live waits and reads reports only while the list is visible and the app is in front.
  Both lists use `mobileSpaces/captainReport.ts` for the preview, links and order.

- **6800** (2026-12-25), `SidebarChrome.tsx`: upstream lets footer buttons shrink when the row is tight. The hat and the voice button do the same, and the widths set by hand are gone.
