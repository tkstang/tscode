---
title: "Swipe through the Inbox"
description: "How the phone keeps questions in place, groups answers and handles a send it cannot confirm."
---

# Swipe through the Inbox

Code is marked `tkstang/swipe-answers`.

**Why.** Opening a thread, finding its question and backing out takes longer than picking an answer. The phone can take the user straight through the questions and keep the conversation a tap away.

## Behavior

The approved design fixes these choices.

- **Go through all** starts a full-screen pass in [Inbox order](phone-list.md). Tapping a row still opens its thread. Swipe sideways to pass over a question or go back. **Open thread** pushes the real conversation over the question, so Back returns to the same place.
- Short messages appear in full. **Read the full message** opens a sheet for longer ones. Dots and a count such as **1/4 in thread** keep related questions together.
- Tapping an answer commits it. The [Needs you panel](needs-you-panel.md) and the pass share picks. A pick made in the panel shows as selected. Only tapping or editing it here lets this pass send it. A thread's picks go out together on completing the group, crossing into another thread or reaching the end. T3 requests go out individually. There is no delay or Undo. A correction is another message.
- Closing with **X** sends even unfinished words entered here. Backgrounding sends finished answers and keeps unfinished words. A known failure offers **Try again** or **Leave and keep them**. Leaving moves a failed correction to the end of the thread's draft. An uncertain result asks the user to check the thread. Only an explicit **Send again** repeats the original message, with the same ID. T3 form and approval responses have no such retry.
- The end counts answered, snoozed and open items. Another pass can take just the open ones.

Implementation choices made by the agent follow.

- The count includes folded sections under the current filters and excludes idle and snoozed rows. It counts questions, so it can exceed the number of threads. A pass keeps its starting kind even if the Inbox resets the filter after the last match disappears.
- The inline limit is 260 characters after removing closing Needs you lines. Previous and next buttons also work without a swipe. Each new page and form field ignores answer taps for 300 ms to catch double taps, including with Reduce Motion.
- Each T3 form shows one field at a time and submits as a unit. A missing required answer or an unseen field keeps the form on the phone, even with prefilled values. A [note](answer-notes.md) typed before a pick travels with it where the provider allows. Multiple choices from a [Blocked reply](reply-asks.md) use the [needs card](needs-card.md) wording and travel together. On Needs you and Blocked pages, words typed before a tap follow the option as a note.
- Snooze puts off one Needs you question or the whole thread for other answerable items. Approvals have no snooze. Private cards, sign-in steps, guest messages, subagent requests and questions with their own answer page lead to the thread.

## How it works

The Inbox passes its ordered rows and the choices from its existing reply scan to `swipeAnswers.logic.ts` in `packages/tscode-shared/src/mobileSpaces`. Open questions suppress a second copy from the reply. A pass keeps its original slots. New arrivals go at the end, unavailable items leave a notice in place and a new revision gets a fresh answer key. The old key lets the user copy unfinished words without offering them for delivery.

In `apps/mobile/src/features/swipe-answers`, the pager mounts only the current page and its neighbors. The session claims each batch before starting asynchronous work. Needs you answers go through `sendAnswers` with the exact picks so the panel's revision check, cross-device message ID and close-after-send rule still apply. A T3 response stays bound to its original request ID. A Blocked reply stays tied to its completed run until this pass sends part of it. The remaining questions then survive that send starting a new run. A reply answered elsewhere before that still closes. The phone never replays a Blocked reply or a swipe answer to a Needs you question on reconnect.

Only the questions being sent are locked. **X** waits up to ten seconds for the pass’s sends. The exit sheet counts outstanding answers as unconfirmed and lets the user leave. Each send still owns its original entry and updates it when the result arrives. A broken [retry group](needs-you-panel.md) releases the remaining questions with a warning. If the composer has a pending settings change, even **Send again** points to the thread’s message box and leaves the original result unconfirmed.

## Known gaps

Kept answers live in memory until the app exits. A phone cannot confirm delivery during a lost connection. Check the conversation before following up. A correction cannot reverse an executed command.

## Updating T3

Check the phone stack and Inbox row filters first. When request kinds or response capabilities change, compare the [sidebar answer rules](sidebar-answer.md) and phone responders before enabling a new kind. Keep private requests in the thread. Run the swipe rules and mobile compiler coverage, then try a grouped answer, a change from another device, Back from a thread and closing with an unfinished field.
