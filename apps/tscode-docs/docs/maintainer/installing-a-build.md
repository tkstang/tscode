---
title: "Installing a build"
description: "How a build gets onto a Mac, how to preview changes live, and how to go back."
---

# Installing a build

From a clean `main`, run `fork/check.sh`, which also builds, then `fork/install.sh <ssh-host|local>...`. **T3 watches the
folder and reloads its window once the new build is in place.** Agents keep running, but it interrupts whoever is
typing, so install a finished piece of work once, not each step of it.

**Install without asking Thomas, unless something about the build is risky** (dec_q6avm3ww5eer). Then ask first. Risky means that
going back wouldn't undo it, such as a new format for stored or shared data, that he has to do something for it to work, that it needs
another T3 version, or that a check or review is missing. Tell him afterwards what changed.

Metas' icon isn't in the repository yet, so build on the Mac that has it. `fork/build.sh` says so when a build lacks it
([metas-view.md](features/metas-view.md)).

The folder is always `~/Code/t3-frontends/ts-code`, whatever the nightly (dec_4nakr4gooqzc). T3 remembers the folder, so
a Mac picks it under **View → Use Custom Frontend…** once and never again, also not after a T3 update. T3 has no way for a
script to choose it: the choice is a question about trust that only the person at the Mac can answer.

The script refuses a Mac whose T3 is another version than the build. So after a T3 update the old build stays for the minute until
the matching one is in.

To go back, run `fork/install.sh --back <ssh-host|local>...`. It puts the newest backup for the T3 on that Mac into the same folder and
keeps the other build as a backup, so running it again undoes it. Don't have him pick a backup folder: T3 would stay on it, and
later installs delete old backups. For an older build, check out its `installed/…` tag. **View → Restore Bundled Frontend** is
T3's own.

For a live preview, run `vp run dev:web` (or `vp run dev:web --share` for a trusted tailnet) and open the printed
URL with **View → Use Custom Frontend…**. For a remote one, compare the fingerprint with the one in the terminal
first: the page runs with the desktop's permissions. See
T3's guide in `docs/user/custom-frontends.md`.
