---
title: "Home"
description: "See captain reports, everything waiting on you, your pull requests and your automations."
---

# Home

Home shows what needs you across every connected machine. Opening it never starts an agent or a new thread.

## Open Home

Click the house icon at the bottom of the sidebar, or press ⌘⇧0. The tabs open **Start**, **Inbox**, **Snooze**, **Pull requests** and **Automations**. Press `[` or `]` to step through them. A number on a tab counts what needs attention there.

## Start

**Needs you** lists threads by how long an answer will take. Choose a kind to narrow the list, then **Go through them** to open those [Inbox cards](#go-through-it-as-cards). Click a row to start with that thread. The question itself appears on the card. If it closes on the way there, you’ll see a notice and the next open card or the end of the list.

**Captains** matches the order, pictures and counts in the sidebar. The captain looking after threads without a captain comes first, then the others by name. Each card shows what the first mate reported and when. Click a name to open its thread or use the box to message that captain directly. Click the heading to see the [crews](captains.md).

**Now and next** shows how long work has been running, the next automations and anything that stopped or couldn't start. **Ready to merge** shows pull requests waiting only for you. It shares the filter on **Pull requests**. A thread still working on one keeps it off Start.

## Read and answer a report

Click **Latest reply** on a captain to read its most recent finished reply. If you chose a thread in Catch up, click its name beside **Change report**. To choose another, pick a pinned thread there or right-click any thread in the sidebar and choose **Show report on Start**. Choose **None** to clear it.

- **Pick a choice.** ⌘-click a list item that starts with a bold choice, such as **A (recommended):**, or a bold question number, such as **D3**. A small box opens with the answer started. Press ⏎ to send it. The box says who gets it: the thread linked in that item, or in the item it is indented under, or else the thread that wrote the report. Check the name before you press ⏎.
- **Reply to a passage.** Select text, then choose **Send as answer**, **Cite** to quote it with your own question, or **Ask in side chat** to open that thread with the quote ready.
- **Write a message.** Use the box at the bottom. It goes to the thread that wrote the report unless you pick another from its menu, which lists every thread the report links to.

While a reply is sending, its text, quote and recipient stay fixed. If the send fails, you can
edit the reply and try again. A sent choice shows a ✓ until the report changes.

## Work through the Inbox

The Inbox is one list, most urgent first: questions and approvals, then manual steps and **Blocked** threads, then runs that stopped, then results you haven't read. Results more than a week old share one folded row.

Select a thread to read its latest reply and act on it:

- **Answer.** For a question, press a number to pick an option, then ⏎ to send. Text you type goes along with your pick, or is the answer if you pick nothing ([more](needs-you.md#add-a-note-or-answer-in-your-own-words)).
- **Answer what an agent left open.** The [open questions](needs-you.md) of a thread show above its message box, one at a time. The conversation goes to the place a question comes from. Your pick on the last one sends the answers and opens the next thread.
- **Reply.** Blocked threads, stopped runs and results have a message box. Press R to go to it. If a thread isn't really blocked, choose **Not blocked on me**.
- **Keep** (E) marks a result read and leaves it under **Kept**, where T3 won't settle it by itself. **Mark unread** brings it back.
- **Settle** (S) closes it. **Open**, **Snooze** and **Pin** work as elsewhere.

A finished row stays where it is and says what happened, and the next one opens. When you come back to the Inbox, finished rows fold into **Done this pass**. To leave them in place, turn off **Fold finished rows when I come back** under **More**.

New work never moves the list. It waits behind the **new** button at the top until you click it.

**Working**, **Snoozed** and **Kept** are folded below the list and can be opened from the bar. All the Inbox keys are in [Shortcuts and settings](shortcuts.md).

### Go through it as cards

Click **Cards** at the top right to hide the list and see one thread at a time. **List** or Esc brings the list back.

- Swipe sideways with two fingers, or press ← or →, to go to the previous or next thread. Swiping also works beside the list.
- Options you picked on a card go out when you turn it. Text you typed waits until you send it. **Skip** sends nothing.
- Press a number to go to an option and ⏎ to pick it, or W to answer in your own words.

After the last card you see what you answered, snoozed and left open, and can go through the open ones again, or on to finished threads you haven't read.

## Manage snoozes

Open **Snooze**, or choose **More › Manage snoozes** in the Inbox. Pick a time under **Until** and click a cell to see what would change. Press ⏎ to apply or Esc to cancel.

- **Needs you** on a [Space](spaces.md#snooze-a-space) includes new requests until it wakes. An awake Space can still show a thread that belongs to both.
- **Needs you** on a group or thread puts aside only current requests, including approvals. A group can reach outside the Space you’re looking at. Waking requests also wakes the threads asleep with them.
- **Threads** snoozes the threads themselves. The preview explains any skips, including threads waiting for approval.

Existing snoozes keep their end times. Choose **Snoozed** to find what’s quiet and wake it early. **Undo** takes back the last change you made here if it’s still current. After undoing a Space’s **Wake**, check any threads you had let through, because Undo quiets them too.

If this Mac follows another Mac’s Spaces, you can still snooze threads and agents’ questions here. Snooze Spaces, approvals and other requests on the Mac you follow.

## Check pull requests

**Pull requests** lists the pull requests linked to your threads that were open when last checked, by who has the next step:

- **Needs you**: something is wrong, and no thread is working on it. The number on the tab counts these.
- **Ready to merge**: approved, or checks pass and no review is waiting.
- **In progress**: a thread, a check or a reviewer has the next step.
- **Not synced**: T3 doesn't know their state yet.

Click a title to open the pull request, or the thread's name to go to its thread.

### Start one thread for several pull requests

1. Select them with the checkbox that shows when you point at a row. ⇧-click selects a range. One that a thread is already working on can't be selected.
2. In the box at the bottom, pick **Fix**, **Babysit**, **Land** or **Self-review**, or write what to do. Type `$` to find any skill. An option is missing when the chosen machine and model don't have its skill, and gray while T3 doesn't know. **Land** merges, so it is never filled in for you.
3. Choose the model, effort and machine. **See full message** shows exactly what is sent.
4. Press ⏎ or **Start thread**. You stay on Home. Pull requests with a problem move to **In progress**; ready ones stay in **Ready to merge** and show the thread at work.

If the thread doesn't start, your message stays in the box.

## Check automations

[Automations](automations.md) opens on **Set up**, where you can search, edit and pause scheduled tasks. **Runs** groups runs by day. Choose one to read the answer, or choose **Week** for the last seven days.

## See sessions from other coding apps

The Inbox can also list Orca and super.engineering sessions that wait on you. Add the Switchboard **Endpoint URL** and **Reader token** in **Settings > TS Code > Home**.

Home's options button, at the top right, then lets you choose **Mixed in**, **Own group** or **Hidden**. Home can't open these sessions. Selecting one tells you where to find it, and **Hide until it changes** removes it for now.

On iPhone, set up [Needs you](phone.md) separately in **More › Settings › Needs you › Switchboard address and token**.

## Open Home when T3 starts

Tick **Open on start** in Home's options button, or turn on **Open Home when T3 starts** in **Settings > TS Code > Home**. It is off by default. It needs at least one project, and does nothing when T3 opens straight to a thread.

## Good to know

- Home covers every Space. Thread lists follow the sidebar's filters. Automations shows schedules even when their threads are hidden. A hidden thread still lists when it needs you. A [snoozed Space](spaces.md#snooze-a-space) keeps its requests and unread results off Start and out of the Inbox, even if a card is already open. No answer is sent when the card goes away.
- If a send can't be confirmed, ⏎ won't repeat it. Check the thread, then use **Send again**.
- A note at the top of a list names any machine Home couldn't reach, so an empty list there may not mean all clear.
- The chosen report, Open on start and the Home keys are saved per device.

For more detail, see [Home Start](../maintainer/features/home-start.md), [Home Inbox](../maintainer/features/home-inbox.md) and [Home pull requests](../maintainer/features/home-pull-requests.md)
