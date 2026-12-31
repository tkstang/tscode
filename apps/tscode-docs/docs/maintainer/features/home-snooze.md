---
title: "Home Snooze"
description: "Preview and undo snoozes across Spaces, groups and threads."
---

# Home Snooze

Code is marked `tkstang/home-snooze`. **Snooze** follows Inbox at `/home/snooze`. The Inbox’s
**More** menu keeps **Snoozed** for its list and adds **Manage snoozes** for this page.

**Why.** A thread can stay visible through another Space, or belong to a group that reaches beyond
the Space on screen. Before putting work aside, you need to see how far the change reaches and
when each part comes back.

## Rules to keep

- Use the same rules as [Snooze Space](snooze-space.md) and [Snooze all needs you](snooze-all.md).
  Only a permanent Space can quiet future requests. Its **Wake** keeps separate deadlines.
  A Space has no action on all its threads (dec_cxaingqgzif4).
- Count approvals among requests to put aside. A thread waiting for approval cannot sleep.
  Keep the question itself off the row (dec_kvb6p7wwyp23). A settled thread cannot be put to sleep.
  List it only for an open request or to wake an existing snooze.
- Build the shared `buildSnoozeView` tree from the same underlying threads and replies as the planner.
  Home’s other lists have already left out held needs. A group takes its subgroups and nested
  threads, including members hidden by filters or in another Space.
  Leave hidden threads off the rows, but name skipped and still-visible threads in the preview
  and result. A fold changes only the list. Hold row order from the first click, scroll or key on, even across filters. Before that, machines still load and those that ask come first.
- A thread lists in each permanent Space it belongs to. Count its own snooze once. One awake
  Space keeps the thread visible through a Space snooze. Give threads outside every permanent
  Space a heading of their own, with no action on the heading. When holds overlap, show the
  one that keeps the thread quiet longest.
- Call `previewSpace` or `previewSnooze` only for the chosen action. Pass the current store
  snapshots to the preview so React refreshes it even when a row’s totals stay the same.
  Run that exact batch. If another Space no longer keeps a listed request visible, leave the Space
  awake and invite another look. Keep existing deadlines. Show the early way
  back even for a partly snoozed group. Waking requests also wakes sleeping threads with those
  requests. A thread with both held and new requests still needs a way to release its earlier holds.
  Undo applies only to changes that are still current.
- **Until** starts at [Last](snooze-last.md) when available, otherwise the preset closest to
  9 AM tomorrow. Keep that instant for this visit. Refuse it once it has passed.
- While following shared snoozes, disable Space actions. Switchboard questions and threads
  can still change. In a mixed batch, name the requests that need the other Mac. Keep the
  machine coverage notes visible and say when a command is queued on this device.

## Known gaps

The preview covers the threads, questions and last replies available here. A reply the app
couldn’t check can contain a request. Changes on another device can arrive after the preview. The page keeps
one Undo for this visit. The result of an action that finishes after leaving goes to a toast.
After undoing a Space’s **Wake**, check the threads you had let through, because Undo quiets them too.

## Check a change

Try a group with a subgroup, one member in two Spaces and another outside the current Space.
Quiet a Space and check which requests remain visible. Put aside current requests, then sleep
threads and undo it. Check both columns in a narrow window and try a deadline that passes while
the preview is open.
