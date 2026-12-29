---
title: "Acting on many threads"
description: "Select several threads or groups, send them all one message, and settle or mark them together."
---

# Acting on many threads

Select several threads or whole groups in the sidebar, then act on all of them from one menu.

## Select threads

⌘-click each thread you want, or ⇧-click to select a range. The first ⌘-click also selects the thread you have open, so ⌘-click that one again if you don't want it.

## Select groups

⌘-click a group's heading, or press ⌘⏎ while it is focused. Do the same again to take it out. You can select threads or groups, but not both at once.

Esc clears the selection. So does opening a thread or clicking a heading.

## Send one message to several threads

1. Right-click the selection and choose **Send message (N)…** for threads, or **Send message to N threads…** for groups. One thread has **Send message…**.
2. Check the threads listed at the top. Click × to leave one out.
3. Write the message. Type `$` to search the skills those threads have, then press ⏎ or Tab to insert one.
4. Press ⏎ to send, or ⇧⏎ for a new line.

Each thread keeps its own model. A working thread gets the message after its current turn. A settled thread you selected yourself is reopened, and the dialog tells you first.

If some sends fail, the dialog stays open. **Retry** sends only to the ones that failed.

## Know who is left out

Threads that can't take the message are grayed out, with the reason beside the name:

| Reason | What it means |
| --- | --- |
| **waiting on your input** | It has an open question, approval or other request. Answer that first. |
| **read-only here** | This device isn't allowed to act on that thread. |
| **doesn't have $name** | The message names a skill that thread lacks. |
| **no longer listed** | It was archived or deleted. |

A **Blocked** thread asked for something in its reply without opening a question, so it does get the message. See [Needs you](needs-you.md).

When you send to a group, its settled and snoozed threads are left out, because a message would bring them back.

## Do something else with several threads

Right-click selected threads to use **Open N threads as split**, **Mark read (N)**, **Mark unread (N)**, **Settle (N)** or **Snooze (N)**. After marking threads read or unread, you can undo it from the bottom of the sidebar.

**Delete (N)** is different: it deletes the threads and their conversations for good. T3 asks first, unless you turned that off in its settings.

Under **Organize**, **New subgroup…** puts the selected threads of one group into a new group inside it. **Nest under…** lists all of them under a thread you pick. If some are pinned it says **Unpin and nest under…**, because pinned threads can't be nested.

If there is just one way to organize the selection, it appears directly in the menu.

## Do something else with groups

Right-click a heading, or use its ⋯ button:

- **Show only this group** or **Show only these (N)** hides the rest of the list. Click the **Only** button beside the Space's name to show it again.
- Under **Organize**, **Add to Space**, **New Space from these (N)** and **New temporary Space from these (N)** file the groups in a [Space](spaces.md).
- **Collapse** or **Expand**, **Open N threads as split** and **Mark all as read** do what they say. See [Split panes](split-panes.md).
- **Organize → New subgroup…** makes a group inside this one. Give it a name and tick the threads that go in. At least one stays in the outer group.
- **Settle N finished threads** skips any thread that is working, waiting, snoozed, or has a failure you haven't seen.

## Good to know

- **Settle N finished threads** includes finished threads whose result you haven't read yet.
- A group's actions cover the threads your current Space and filters list, including those in closed sections.
- If T3 can't confirm a send, it won't send again. Check that thread, since the message may have arrived.
- Closing the dialog keeps an unsent message until you reload.
- The message box takes text and skills only, with no attachments.

How it works: [Bulk send and group selection](../maintainer/features/bulk-send.md)
