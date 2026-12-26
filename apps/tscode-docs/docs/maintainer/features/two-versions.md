---
title: "Two versions"
description: "Why Settings shows T3's version and TS Code's apart, and warns when they don't match."
---

# Two versions

A custom build replaces T3's screens, including the About page, so that page showed the version the build was made for. After an
update on 2026-12-25 it still read 6683 while T3 was on 6805, and looked as if the update had failed.

- **Settings › About** shows T3 Code's own version and, under it, TS Code's commit and the version it was built for.
- **A notice at the start** says when the two differ and what to do. It stays until closed. An update restarts the app, so this is
  the moment it matters.

T3's version comes from the desktop app (`desktopUpdateStateAtom`), or in a browser from the server. `fork/build.sh` puts the commit
into the build. Without it, in development and tests, nothing is compared.

Since 6833 T3 uses the running app's version itself, for updates and in its own About row (`useRunningAppVersion`). About keeps our
`useT3Version`, which also knows the server's version in a browser. The check for servers that are behind still uses `APP_VERSION`:
the build's code speaks that version's protocol, whatever T3 is installed.
