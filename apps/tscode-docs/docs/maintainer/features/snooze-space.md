---
title: "Snooze Space"
description: "Quiet a permanent Space across Macs and still see what needs an answer inside it."
---

# Snooze Space

Edits in upstream files are marked `custom: … (tkstang/snooze-needs)`. Decision
`dec_wvle3s6liy2m` in the tscode Meta. Ask before reversing it and record its replacement here.

[Home Snooze](home-snooze.md) offers the same Space snooze and Wake beside groups and threads.

## What stays quiet

A person can put one area of work aside and still visit it to answer questions. **Snooze Space**
uses the [usual times](snooze-last.md) from either the dot's right-click menu or **⋯**.
The dot stays gray and its description gives the deadline in the app's time format. Open the
Space to see the time and **Wake**, also in its own window. Arrow keys reach **Wake** in the menu.
Snoozing the open Space leaves it open. Both changes offer **Undo** while the choice is still current.

- Use current membership. A new request or a thread that moves in belongs to the same break.
  A single awake permanent membership keeps the thread visible everywhere. Temporary views
  and All have no vote. Permanent Unspaced counts by its usual rule. A thread with no permanent
  Space stays visible.
- The sidebar sees through the open Space's own snooze, including its Inbox. [Every Space](every-space.md)
  cannot bring another Space's held requests back. Outside, the thread takes its usual place
  without the request. Keep working rows, pins, groups and settled threads. Opening the actual
  thread always shows its questions. No message, read receipt, thread snooze or Switchboard
  change follows from a Space snooze.
- Apply the rule before counting questions, approvals, other requests and Blocked, including
  needs in a reply. Suppress failures, limits and unread results too. Home, voice, background
  announcements and notifications always look from outside. Keep observing updates silently
  so Wake doesn't replay them. A voice watch that predates the hold consumes a held result silently, even if the Space goes quiet during the read. Asking to hear when it finishes during the hold overrides that hold. Asking about a thread by name still works.
- A lead's report can mix its own needs with links to other threads. Pair each need with its
  destination before sorting by urgency. Omit only held targets even when the question list
  is stale or truncated. Only a fresh, complete list can help prove an answer.
- **Settle finished** checks every member against the underlying requests, in-place replies
  and captain counts. A quiet lead can still need an answer. Neither a row nor a captain
  offers **Mark unread** for an unread result that the Space hides.
- A held Home Inbox card leaves the pass immediately, even if the thread now falls behind a
  filter. Keep its place for Wake. Pick the next matching card from the original position in
  the same group, keeping results separate from waiting work. Skip the action for turning a
  card, which could send picked answers.

## How it works

`heldNeeds` in the shared Space membership code compiles one test for a view. The web client marks
only held shells, reuses their copies and leaves the originals for chat and actions. This lets
sidebar partitions, captains and Home use their usual rules. Each window sets one timeout for
the next deadline and checks again on focus and page restore. An offline Mac can wake on time.
Background reads reuse the last membership test while the projects, primary environment,
settings, Spaces and active snoozes stay the same.

A snooze can end while a machine is disconnected. Threads it held then stay silent the first
time they are seen again, and everything after that notifies. Don't compare event times with the
snooze instead: a request that comes up from a side chat has no time of its own, and guessing
one silenced fresh approvals. So what happened between the end and the reconnect is silent too.
It still lists.

[Sharing](edit-spaces.md) uses a companion because older clients reject extra fields in the Spaces
snapshot. Authenticated `GET /spaces` advertises `Spaces-Need-Snoozes: 1`. The versioned
`/need-snoozes` document looks like this.

```json
{
  "version": 1,
  "entries": { "space:garden": { "at": 1800000000000, "by": "desk", "choice": 1800003600000 } }
}
```

Keys use the first colon to separate kind from ID. Keep unfamiliar choices intact. [Snooze all needs you](snooze-all.md) adds thread choices, including a way to wake one member while the rest of the Space stays quiet. Times are Unix milliseconds. Wake writes a dated null choice so
an older snooze cannot win on reconnect. Edit merges each key by time, then device, and retries
a stale version. A final choice comparison breaks same-device ties. Follow shows the shared
copy while keeping local choices. A supported service with no snooze document yet (404)
means the shared copy is empty. Off uses the local copy. Without the header, snoozes stay
editable locally and Settings says so. Older Macs ignore the separate document.
Phone build 31 reads and caches it when the service offers it. With the write token the phone
can snooze and wake a permanent Space and change holds on current requests.

In Edit, Wake takes effect on this Mac as soon as it is saved. If sending fails, the next
refresh tries again, including when a hidden window regains focus. Another Mac still shows
the snooze until it reads the change or reaches the deadline. There is no separate pending
indicator for this document.

## Deletion and limits

- Removing a Space locally or making it temporary clears its active snooze. Creation uses fresh
  IDs. Reusing an ID after that clear starts awake. A missing or temporary Space never holds
  anything. An incoming list alone cannot prove deletion because the documents arrive separately.
  An exact ID restored without a clear therefore resumes an unexpired snooze.
- Limit the document to 2,000 entries and 1 MiB. Under entry pressure remove expired Space and thread
  choices or clears older than 30 days first. Preserve live choices and unfamiliar kinds.
  A very old offline copy can outlive a discarded clear.

## Known gaps

- When a lead repeats only the headings of its needs in a last message, their links are lost and a
  held need still shows on the lead.
- A voice watch on a run that ends behind a queued one during the snooze reports it after Wake.
- A card that changes from waiting to finished and is held right then can be followed by the next
  waiting card instead of the next result.
- A single unlabeled recap decision can join the wrong need once a held one is left out.

## Check a change

Try an overlapping project and group, then move a thread while the Space sleeps. Compare All,
the open Space, a second window and Home. Wake and undo it. Check that an individually snoozed
question stays asleep. Use the Space editor tests' temporary service for two-device checks.
