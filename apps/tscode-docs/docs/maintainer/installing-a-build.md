---
title: "Installing a build"
description: "How a build gets onto a Mac, how to preview changes live, and how to go back."
---

# Installing a build

From a clean `main`, run `fork/check.sh`, which also builds, then `fork/install.sh <ssh-host|local>...`. **T3 watches the
folder and reloads its window once the new build is in place.** Agents keep running, but it interrupts whoever is
typing, so ask Thomas first, for each Mac that uses it (dec_42oof4gbnn33).

The folder is always `~/Code/t3-frontends/ts-code`, whatever the nightly (dec_4nakr4gooqzc). T3 remembers the folder, so
a Mac picks it under **View → Use Custom Frontend…** once and never again, also not after a T3 update. T3 has no way for a
script to choose it: the choice is a question about trust that only the person at the Mac can answer.

The script refuses a Mac whose T3 is another version than the build. So after a T3 update the old build stays for the minute until
the matching one is in. To go back, choose the newest `ts-code-backup-<nightly>-…` folder for the nightly T3 is on, or
build an `installed/…` tag. **View → Restore Bundled Frontend** is T3's own.

For a live preview, run `vp run dev:web` (or `vp run dev:web --share` for a trusted tailnet) and open the printed
URL with **View → Use Custom Frontend…**. For a remote one, compare the fingerprint with the one in the terminal
first: the page runs with the desktop's permissions. See
T3's guide in `docs/user/custom-frontends.md`.
