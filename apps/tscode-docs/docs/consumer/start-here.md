---
title: "Start here"
description: "Load TS Code in the T3 Code desktop app, check which build you are on, and go back to T3's own version."
---

# Start here

TS Code runs inside the official T3 Code desktop app. It replaces only what you see. Your servers, agents and
threads stay the same, so you can switch back at any time.

## Load it

1. Finish or copy anything you are typing. Switching reloads the window.
2. Choose **View → Use Custom Frontend…**.
3. Browse to the folder of the build, then choose **Trust and Use**.

T3 remembers the folder on this device, also after an update. Builds always go in the same folder, `ts-code`, so you do this
once. The window reloads by itself when a new one is in place.

## Go back

- **To T3's own version:** choose **View → Restore Bundled Frontend**.
- **To the build before this one:** load the newest `backup` folder for the same T3 version. They are
  next to the build you use, and the number after `backup-` is the end of the version. The window reloads.
  Pick `ts-code` again afterwards: new builds only go there, and old backups are deleted.

## Check that it matches T3

A build is made for one version of T3. **Settings › About** shows both: T3 Code's version, and TS Code's with the version it was built for.
If they don't match, a notice says so when the app starts. Go back to T3's own version with **View › Restore Bundled Frontend** until
there is a new build.

## Good to know

- The settings TS Code adds are under **Settings › Custom T3**. They stay on each device unless you turn on [Publish Spaces](phone.md#get-your-spaces-onto-the-phone) to share Spaces and filters with your phone.
- Your Spaces, splits and filters are kept when you switch back, and are there again when you return.
- Everything TS Code adds is in English only.

Next: [What needs you](needs-you.md). To install a build, see
[Installing a build](../maintainer/installing-a-build.md).
