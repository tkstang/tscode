---
title: "Scripts"
description: "What each script in the fork folder does."
---

# Scripts

They live in `fork/`. Nothing here ships in the app. Each script's header says how to call it.

- `check.sh`: format, lint, types, client-runtime, web and Space service tests, and the web build.

## Checks on GitHub

`.github/workflows/fork-check.yml` ("Fork check") runs the same checks on GitHub's own machines for each push to `main`,
`tkstang/**` or `fix/**` (dec_ub2jxof6zans). Before merging a branch, it must have **succeeded for that branch's latest commit**. A
skipped or older run proves nothing, and GitHub doesn't enforce it.

- It runs on pushes, not pull requests, so nobody without push access can start it. Don't copy outside changes to a
  branch here before reading them.
- It has no secrets and only reads the repository. Don't add a self-hosted runner: any workflow could then use it.
- Besides it, only **Fork docs** and **Fork nightly dry run** are on. All of T3's own workflows are switched off in the
  repository's Actions page. GitHub lists a new one only after its first event, so look again after each T3 update.
- **Fork docs** runs on `main` only, so a stale index shows up after the merge. When a page's title or description
  changes, run `pnpm exec oat docs generate-index --docs-dir docs --output index.md` in `apps/tscode-docs` first.
- `build.sh`: the web build alone. It records the commit it was built from.
- `build-side-panel.sh`: the [browser side panel](features/side-panel.md) as an unpacked extension, in its own folder.
- `install-side-panel.sh`: builds that and replaces it on each Mac named that already has one. `install.sh` runs it.
- `check-build.sh`: confirms the web build is of HEAD and holds every marker in `features.tsv`. Give a new
  feature a row there.
- `install.sh`: puts the build in the one folder T3 loads, on each Mac named, keeps the two newest backups, tags the commit and
  pushes the tag. It refuses a Mac on another T3 version. `--back` swaps in the newest backup.
- `dry-run.sh`: trial-merges a nightly and lists the conflicts, changing nothing.
- `port-review.sh`: lists what a nightly can break without a conflict. Give a branch and paths to use it for another
  client, such as `apps/mobile`.
