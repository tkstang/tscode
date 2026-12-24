---
title: "Scripts"
description: "What each script in the fork folder does."
---

# Scripts

They live in `fork/`. Nothing here ships in the app. Each script's header says how to call it.

- `check.sh`: format, lint, types, client-runtime, web and Space service tests, and the web build.
- `build.sh`: the web build alone. It records the commit it was built from.
- `check-build.sh`: confirms the web build is of HEAD and holds every marker in `features.tsv`. Give a new
  feature a row there.
- `install.sh`: puts the build on a Mac, keeps the two newest backups of each nightly, tags the commit and pushes the tag.
- `dry-run.sh`: trial-merges a nightly and lists the conflicts, changing nothing.
- `port-review.sh`: lists what a nightly can break without a conflict. Give a branch and paths to use it for another
  client, such as `apps/mobile`.
