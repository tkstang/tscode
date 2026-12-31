---
title: "Snooze all needs you"
description: "Put current requests aside across a team, group, Meta or project, or snooze the threads themselves."
---

# Snooze all needs you

Decisions `dec_mgqssxivqftn`, `dec_cxaingqgzif4`, `dec_2u2w43b4ginr` and
`dec_bp72wqudzb2d` in the tscode Meta. Ask before reversing these decisions and record the
replacement here. Upstream edits carry `custom: … (tkstang/snooze-all)`.

[Home Snooze](home-snooze.md) previews these actions on groups, subgroups and single threads.

## Choose what sleeps

A person clearing a backlog still wants to hear about new work. **Snooze all needs you**
takes one snapshot when the person picks a time. The requests leave every view, including
their own Space. Working threads continue, pins stay put and unread results stay unread.
**Snooze all threads** uses normal T3 snooze commands, including for running threads.
Name skipped threads, including those waiting for approval. Both actions preserve existing
deadlines and use the [row's times](snooze-last.md).

Keep all four actions together in the state section of the [menu](menu-order.md).
Disable empty actions. A thread that also leads a Meta can have separate team and Meta
menus. Resolve membership again at the pick, across all loaded unarchived threads.
A fold, a filter, a Space window or an extra copy of a row must never change the result.

- A group includes subgroups and nested rows. Several selected groups share one action.
- A captain includes its crew and nested threads, and ends where another captain or a mate of
  one begins. Include the captain's own needs. Exclude the captain from both thread actions
  so its tile stays available.
- The crew of the captain for threads without one includes those it would look after if they were awake, or nothing could wake them all again.
  Only the bulk snoozes count them. Lists and numbers leave them out. A settled captain’s snoozed threads belong here too, as its awake ones do.
- The captain for threads without one takes a thread only once every starter above it is known. Until then the thread can
  be another captain’s, also when the machine that knows is offline. Leave it alone and name it as skipped. Opening the menu
  reads the missing links, so the pick usually knows them. A deleted starter can never tell, so snooze its threads by hand.
- Snoozing threads leaves out settled ones, which would come back when they wake, and subagents,
  which have no row of their own.
- A Meta includes the threads that belong to it and its descendants. A project includes
  its copies on every machine in the logical project.
- A Space gets **Unsnooze all needs you** beside [Snooze Space](snooze-space.md).
  **Wake** alone preserves separate snoozes. The broader action clears the Space and
  wakes current needs, including individually snoozed questions and sleeping threads
  with requests. Leave a sleeping thread alone if it has no request.

## Remember only what changed

Switchboard owns open questions. Use the same revision, reader, deadline checks and save
lock as a single question. Send at most four at a time. A failed write stays failed so
a delayed retry cannot undo a later decision. A thread snooze pairs open questions with
the thread deadline after T3 accepts or queues the command. Wake uses that same deadline
to find its questions, including when T3 wakes a thread by itself, for a new request, a message
or a pin. Remember when a thread was woken here: its own command then sends the questions once,
also when that fails, and a thread woken while its questions are still being put aside gets them
back. Don't use a timer for this, which undid a quick Undo. A different deadline wins.
Switchboard does not record why a question was snoozed, so an independent snooze for
the identical instant is indistinguishable. A question absent from the loaded list cannot
be sent. The existing outbox covers thread commands only.

For other needs use the [separate snooze document](snooze-space.md). A key such as
`thread:desk:proof` has a dated choice like this, with Unix milliseconds.

```json
{
  "at": 1800000000000,
  "by": "desk",
  "choice": {
    "holds": { "approval:print": 1800003600000 },
    "awake": { "through": 1799999900000, "until": 1800007200000 }
  }
}
```

Each hold names a request, background task, reply run or failure. Use the origin of a
rolled-up request when available. Aggregate signals such as guest counts have less
information. A replacement with the same aggregate and no new message or run can look
identical. Never sync the text of a question, reply or error. Drop expired thread choices
under pressure. A dated clear still wins over an older hold. Two Macs merge different
keys independently. Concurrent edits of one thread use the newest whole entry, then
the device tie-breaker. Older clients preserve the entry without acting on it.

The optional awake choice lets one thread through the older snoozes of its Spaces.
Use the latest of those start times and deadlines. A new Space snooze wins. Independent
request holds still apply. When a hold ends offline the notification watcher keeps its
first reconnect observation silent. A voice watch requested during the hold still speaks.
A watch already running when the hold starts consumes a held stop silently.

Each bulk action offers one Undo for its successful changes. Check the saved entry,
thread deadline or question revision and time again before restoring anything. Keep
the original requests available to Settle finished even when a lead or captain reports
them for another thread. For reports without paired links, keep the original ordering
and omit the report only when every target can be left out.

## Known gaps

- Undo of a Space's **Wake** also quiets threads that were let through that snooze before.
- A thread that voice snoozes while its machine is offline keeps its questions open.
- A thread that takes over a whole group's snooze by joining it keeps its questions open.
- Requests held **Indefinitely** stay in the document after they are answered.

## Check a change

Replace an approval while its captain is quiet. Snooze a group with a nested question
and another question already asleep. Change the first question on a second device,
then undo. Check both the hat and the lead panel, the Home pass and the open Space.
Use the local temporary service in the Space editor tests for sync.
