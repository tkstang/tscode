---
title: "Installing a build"
description: "How a build gets onto a Mac, how to preview changes live, and how to go back."
---

# Installing a build

From a clean `main`, run `fork/check.sh`, which also builds, then `fork/install.sh <ssh-host>`. **T3 watches the
folder and reloads its window once the new build is in place.** Agents keep running, but it interrupts whoever is
typing, so ask Thomas first (dec_42oof4gbnn33). After a move to a newer nightly the folder is a new one, so Thomas picks it under
**View → Use Custom Frontend…** once. To go back, choose the newest `custom-<nightly>-backup-…` folder for the nightly T3 is on under
**View → Use Custom Frontend…**, or build an `installed/…` tag. **View → Restore Bundled Frontend** is T3's own.

For a live preview, run `vp run dev:web` (or `vp run dev:web --share` for a trusted tailnet) and open the printed
URL with **View → Use Custom Frontend…**. For a remote one, compare the fingerprint with the one in the terminal
first: the page runs with the desktop's permissions. See
T3's guide in `docs/user/custom-frontends.md`.
