---
title: "Automations in Home"
description: "Why Set up shares T3's scheduler, how hours survive a save and what counts as a problem."
---

# Automations in Home

Decisions `dec_jw2srvzhh3e3` and `dec_kxq42uetnkbh` keep [Automations](../../consumer/automations.md) in Home, with its own second row. Dozens of schedules need search and bulk changes. The Automations Space lists threads, so it can't cover tasks without one. T3's Scheduled tasks settings still own the full webhook form.

## What to preserve on a T3 update

- **One live feed per machine.** Captains, the sidebar mark and Home share T3's subscription. Count active dispatch failures and policy blocks across the whole feed. Runs still shows the earlier 12-row view. A successful dispatch says nothing about how the agent finished.
- **Two different machines can own the same ID.** Scope drafts, selections and actions to the task host. A creator on another machine can supply the captain. Prefer the captain or first mate that made the task, then the destination thread's crew. Drafts and pending saves stay in memory across routes. T3 derives the new task ID from the command ID, so retries must reuse it.
- **Check before each switch.** T3 queues writes per machine. Await each reply before checking the next task's timestamp, including on Undo. Even a routine run changes that timestamp, so the editor compares configuration instead and saves the live switch state. T3 offers no compare-and-swap after dispatch.
- **Hours live in the check.** The first line matches the host's padded hour as text in `/bin/sh`. Only strip a line identical to one we generate, including the marker. A near match is somebody's command. Offer hours only on a Mac or Linux server with checks. Scheduled checks run in the thread's folder, existing checkout or project root and time out after 60 seconds. Manual runs bypass them.
- **Keep invisible settings.** Omit send mode on edits so T3 keeps the latest value. Include it on copies. Check the draft round-trip test against any new upsert fields. Don't substitute a default model when a provider is offline. T3 retains a webhook's stored secret, filters and duplicate rules when the corresponding values are omitted.

Edits in upstream files carry `tkstang/automations-page`. After a port, check a failed active task beyond the Runs limit, two machines with the same task ID, and switching rows with an unsaved overnight window.
