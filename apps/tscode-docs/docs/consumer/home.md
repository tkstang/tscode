---
title: "Home"
description: "See one thread's report, everything waiting on you, your pull requests and your automations."
---

# Home

Home shows what needs you across every connected machine. Opening it never starts an agent or a new thread.

## Open Home

Click the house icon at the bottom of the sidebar, or press ⌘⇧0. Home has four pages: **Overview**, **Inbox**, **Pull requests** and **Automations**. Press `[` or `]` to step through them. A number on a tab counts what needs attention there.

## Choose the thread Overview shows

Overview shows the latest finished reply of one thread you pick. It suits a thread that reports on others, such as a [captain](captains.md).

Right-click any thread in the sidebar and choose **Show on Home Overview**. To switch later, use **Change** on Overview, which lists your pinned threads.

## Answer a report from Overview

- **Pick a choice.** ⌘-click a list item that starts with a bold choice, such as **A (recommended):**, or a bold question number, such as **D3**. A small box opens with the answer started. Press ⏎ to send it. The box says who gets it: the thread linked in that item, or in the item it is indented under, or else the thread on Overview. Check the name before you press ⏎.
- **Reply to a passage.** Select text, then choose **Send as answer**, **Cite** to quote it with your own question, or **Ask in side chat** to open that thread with the quote ready.
- **Write a message.** Use the box at the bottom. It goes to the Overview thread unless you pick another from its menu, which lists every thread the report links to.

While a reply is sending, its text, quote and recipient stay fixed. If the send fails, you can
edit the reply and try again. A sent choice shows a ✓ until the report changes.

## Work through the Inbox

The Inbox lists **Needs you**, **Ready for you** (results you haven't read), **Working** and **Snoozed**. Working and Snoozed start folded.

Select a thread to read its latest reply and answer its question or approval there. For a question, press a number to pick an option, then ⏎ to send. Text you type goes along with your pick, or is the answer if you pick nothing ([more](needs-you.md#add-a-note-or-answer-in-your-own-words)). **Open**, **Snooze**, **Settle** and **Pin** sit above the reply. All the Inbox keys are in [Shortcuts and settings](shortcuts.md).

## Check pull requests

**Pull requests** lists the pull requests linked to your threads that were open when last checked, most urgent first. Click a title to open it, or **Thread** to go to its thread.

## Check automations

**Automations** shows the latest run of each scheduled task, 12 at most, with failed, blocked and running ones first. **Dispatched** means the run started, not that the agent succeeded.

## See sessions from other coding apps

The Inbox can also list Orca and super.engineering sessions that wait on you. Add the Switchboard **Endpoint URL** and **Reader token** in **Settings > Custom T3 > Home**.

Home's options button, at the top right, then lets you choose **Mixed in**, **Own group** or **Hidden**. Home can't open these sessions. Selecting one tells you where to find it, and **Hide until it changes** removes it for now.

## Open Home when T3 starts

Tick **Open on start** in Home's options button, or turn on **Open Home when T3 starts** in **Settings > Custom T3 > Home**. It is off by default. It needs at least one project, and does nothing when T3 opens straight to a thread.

## Good to know

- Home covers every Space but follows the sidebar's filters. A hidden thread still lists when it needs you.
- A **Blocked** thread has no question to answer in the Inbox. Open it to reply.
- If a send can't be confirmed, ⏎ won't repeat it. Check the thread, then use **Send again**.
- A note at the top of a list names any machine Home couldn't reach, so an empty list there may not mean all clear.
- The Overview thread, Open on start and the Home keys are saved per device.

How it works: [Home Inbox](../maintainer/features/home-inbox.md)
