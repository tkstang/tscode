---
title: "Automations in Home"
description: "Why Set up shares T3's scheduler, how hours survive a save and what counts as a problem."
---

# Automations in Home

Decisions `dec_jw2srvzhh3e3` and `dec_kxq42uetnkbh` keep [Automations](../../consumer/automations.md) in Home, with its own second row. Dozens of schedules need search and bulk changes. The Automations Space lists threads, so it can't cover tasks without one. T3's Scheduled tasks settings still own the full webhook form.

## What to preserve on a T3 update

- **One live feed per machine.** Captains, the sidebar mark and Home share T3's subscription. Count active dispatch failures and policy blocks across the whole feed. A successful dispatch says nothing about how the agent finished.
- **Two different machines can own the same ID.** Scope drafts, selections and actions to the task host. A creator on another machine can supply the captain. Prefer the captain or first mate that made the task, then the destination thread's crew. Drafts and pending saves stay in memory across routes. T3 derives the new task ID from the command ID, so retries must reuse it.
- **Check before each switch.** T3 queues writes per machine. Await each reply before checking the next task's timestamp, including on Undo. Even a routine run changes that timestamp, so the editor compares configuration instead and saves the live switch state. T3 offers no compare-and-swap after dispatch.
- **Hours live in the check.** The first line matches the host's padded hour as text in `/bin/sh`. Only strip a line identical to one we generate, including the marker. A near match is somebody's command. Offer hours only on a Mac or Linux server with checks. Scheduled checks run in the thread's folder, existing checkout or project root and time out after 60 seconds. Manual runs bypass them.
- **Keep invisible settings.** Omit send mode on edits so T3 keeps the latest value. Include it on copies. Check the draft round-trip test against any new upsert fields. Don't substitute a default model when a provider is offline. T3 retains a webhook's stored secret, filters and duplicate rules when the corresponding values are omitted.

## Reading runs

The scheduler reports dispatch. The thread owns the outcome. On opening Runs, read only `runs` from each distinct bound thread. A task that starts a new thread each time never gets a binding. Use the sidebar's unbound schedule classifier on loaded shells from the last seven days, or all loaded candidates for a single task from Last runs. The shell only nominates a candidate. Join the scheduled prompt ID to the task on that machine, keeping colons in task IDs. Join the reply by thread and run ID, even across pages. A successful dispatch, a closing request and the exact last line `Run result: nothing new` mean different things. Keep Settings on dispatch status.

Reading every answer for one day took 28 history calls with 50 synthetic schedules. Only visible rows of the open day and the selected answer drive reads, at most two at once per machine. Start with the bounded snapshot for a valid cursor and keep whole turns available. Older pages use the conversation view. Ask for a distant prompt by message ID and keep a detached result separate from the normal cursor. A rollback or cancellation before starting hides the prompt, so skip history entirely for those runs. The week and search use what is already loaded. A live change to the latest run refreshes that thread after any pending projection finishes. Sharing its query atom could replay the old status.

The device remembers up to eight destinations per task because T3 keeps only the current binding. The local cache shares a 750,000-character budget between those destinations and finished replies. Eviction can lose earlier destinations. A reply belongs to one completion of one run. Prune it against the projection and the host's live tasks, leaving offline hosts alone. Merge changed entries into the latest stored copy so a second tab closing does not overwrite the first.

Edits in upstream files carry `tkstang/automations-page` or `tkstang/automation-runs`. After a port, check two machines with the same task ID, switching rows with an unsaved overnight window and a reply split across history pages.
