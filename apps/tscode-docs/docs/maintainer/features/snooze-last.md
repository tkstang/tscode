---
title: "Snooze times"
description: "Snoozing to the last custom time again, and custom dates that start at 8:00 AM."
---

# Snooze times

Edits in other files are marked `(tkstang/snooze-last)`.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and
> ask Thomas. When he agrees, record the new decision with `replaces` and update this page in the
> same change.

## Decisions

Both are Thomas's, from 2026-12-27.

- **Last.** Every snooze menu offers the last time picked in **Custom…** again, with its day and
  time, as long as it is still ahead. Gmail does the same (dec_ezt4lsvuy4hg).
- **8:00 AM.** A date picked in **Custom…** starts at 8:00 AM instead of the current time of day
  (dec_uee4lzjjpkw6).

Agent calls: **Last** also remembers a custom duration, as the time it came to. It shows even when a
preset has the same time, as in Gmail. It is saved on this device. A time typed by hand stays when
another date is picked. When 8:00 AM has passed on the picked day, the time is an hour from now, as
in T3, or 11:59 PM when that would be tomorrow.

## How it works

`lastCustomSnooze.ts` keeps the time. `finishCustomSnooze` saves it, and `resolveSnoozePresets` in
`Sidebar.snooze.ts` adds it after T3's presets, so every menu gets it: the clock button, the
right-click menus of one and several threads, [bulk snooze menus](snooze-all.md), [Snooze Space](snooze-space.md) and Home's Inbox. Those menus only move
the line above **Custom…** so that **Last** sits below it.

The phone keeps its own last custom instant across restarts. The shared formatter supplies the label
for a row, an open chat, a selection, a group or a question. Check again at selection time because a
native menu can stay open past the deadline. The phone’s date picker keeps its existing defaults.

## Updating T3

If T3 adds a snooze menu, move the line there too. If T3 remembers custom times itself, drop ours.
