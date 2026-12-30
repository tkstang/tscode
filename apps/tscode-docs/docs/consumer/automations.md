---
title: "Automations"
description: "Find scheduled tasks across machines, change their hours and pause several together."
---

# Automations

Open **Home → Automations** or click the timer at the bottom of the sidebar. The number counts active automations that couldn't start on their last run or that a policy blocks. **Problems** lists them.

## Find a schedule

**Set up** opens on active automations across all connected machines. Press `/` to search names, threads, projects, captains and instructions. Choose **Paused** or **All** to include paused tasks. Try **Kind → Loops** for repeating tasks named `kim-loop`.

Pick a heading to sort, or **Group** to put a project's or captain's automations together. Your sort and grouping stay on this device. The captain is the one who set up the automation, including through a first mate. Otherwise it follows the thread's crew.

## Set up or change an automation

Choose **New automation** or open a row. Choose an interval, a time on particular days, or a single date and time. Fixed times use the machine's clock. Enter a one-time run in your own local time.

- **Limit hours** restricts an interval to part of the day on the machine that runs it. From 10 PM until 7 AM includes midnight and stops at 7 AM. The next scheduled check can still fall outside those hours.
- **Check first** runs a command before starting the model. A nonzero exit skips that run. The command has one minute. **Run now** uses the saved instructions and skips both the check and hours.
- Under **Where it runs**, choose the machine and project for a new automation. A thread you select uses its own model. A duplicate starts enabled, even when you copy a paused automation.
- **Save** applies changes. Close the editor with **Escape** or visit another page and come back to your draft. **Cancel** discards it. Reloading or closing the app clears all drafts. If another device changed the task, **Load latest** discards your edits and opens the current settings.
- For a webhook, use **Edit in Settings**. If you only have read access on a machine, you can inspect its tasks here.

## Pause or delete

Use a switch, or select several rows and choose **Pause** or **Resume**. Folding a group clears its selection. **Undo** reverses changes that succeeded. Pause, Resume and Undo skip automations that changed while waiting. Outside Active, **Select loops** selects paused loops you can change within your search, machine and captain filters. Look over the selection before deleting. **Delete** is permanent. The threads and their history stay.

## Check a run

Open **Runs** to see what happened across machines, or choose **Last runs** in the editor for just that automation. Open a day to see the newest runs first in your local time. **Week** compares the last seven days. Pick a day to filter the list, then **Clear filters** to see everything again.

Choose a run to read its answer. **Open thread at answer** takes you to the reply in context. **Set up** opens the schedule. Press **Escape** to close the answer.

**Queued** shows when the run was requested. Once it starts, the time changes to the actual start. A completed run starts as **Done**. Replies load as you scroll. **Asked you** means the answer closes with a request for you. To fold uneventful check-ins together, tell the automation to end each quiet reply with exactly `Run result: nothing new` on a line of its own. Open **Nothing new** to see them. Search and those two outcomes include only answers already loaded on this device. The device keeps a limited cache of replies.

**Failed** means a run failed after T3 recorded it. For a task that couldn't start, check **Set up → Problems**. Skipped checks leave no run, and only the latest delay is known. Successful one-time tasks disappear from the list.

If each run starts a new thread, Runs checks the last seven days of threads loaded here. Use **Last runs** to include older loaded threads for one automation. Threads that are no longer loaded or that you renamed or replied to may be missing. If you changed the destination, earlier runs can appear only if this device remembers the old thread.
