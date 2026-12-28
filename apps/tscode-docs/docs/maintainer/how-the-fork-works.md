---
title: "How the fork works"
description: "Why this is a web-only fork, and the rules for changing it."
---

# How the fork works

A personal fork of [T3 Code](https://github.com/pingdotgg/t3code). The official desktop app loads its web client
through **View → Use Custom Frontend…**. The servers and the desktop shell stay stock. A personal phone app is
built from the same repository, on its own branch.

**Why a fork.** Thomas runs many agent threads at once, across several Macs, for work and personal projects.
The stock sidebar lists them together, and it was hard to see which ones needed an answer. Almost everything
here serves three aims: show what needs Thomas, hide what doesn't matter now, and act on many threads without
opening each one.

**Why web only.** Work that also changed the server, desktop or wire contracts would conflict with
every nightly, and would stop matching the official app. Settings the fork adds therefore live in the
browser storage of each device. [Sharing Spaces](features/mobile-spaces.md) can send a copy to a separate
service if you enable it. The T3 server stays unchanged.

## Rules

- **`main` is the app** (dec_scwjbvc4u46v). It is upstream at one nightly plus everything on this page, and every
  installed build comes from it. The nightly must match the T3 version Thomas runs:
  `git describe --tags --abbrev=0 --match 'v*nightly*'` names it.
- **Work on a short branch from `main`, in its own worktree.** Squash a feature or fix into one commit that says
  what it does, so it can be reverted, and merge it once its checks and review pass. Delete the branch after.
- **Pushing doesn't wait for Thomas to test** (dec_pyvzhfi2wm2d). What he hasn't tried goes on the testing list in
  the `custom-t3` Meta. **Ask him before each install** (dec_42oof4gbnn33): T3 reloads its window when a build lands.
- **Feature pages change with the code,** in the same commit. Before changing how a feature behaves, read its
  page and check the decision it cites. Many pages name a `tkstang/<feature>-<nightly>` branch: until 2026-12-24
  each feature had one per nightly. Those branches are history; the `custom: … (tkstang/<feature>)` comments in
  the code still mark what belongs to a feature.
- **Decisions live in Metas,** Thomas's private decision record: `custom-t3` for the fork, `t3-home-design`
  for the December 2026 sidebar redesign and Home's next design, `switchboard` for the services voice and Home
  read. The `dec_…` IDs on each page point there. Ask Thomas before reversing one.
- **Keep upstream's files close to upstream's.** New code goes in the fork's own files, and an edit in an
  upstream file stays a line or two. That is what keeps updates cheap.
- **Fork tests go in fork-owned files,** next to the fork's code. Tests added to upstream's files conflict on
  updates. Some upstream files still hold ours, and `port-review.sh` lists them; move them out when one
  conflicts. A test that needs upstream's private setup may stay.
- **T3's own name and links stay.** This frontend runs inside the official app, so there is no rebranding. Only
  a link that would send a problem in the fork to upstream is wrong here. The one exception is
  the sidebar's header, where Thomas asked for the TS logo in place of T3's (2026-12-28, `tkstang/header-logo`). Its color is
  the `--ts-logo` token in `index.css`, or the text color, as Settings → Custom T3 → Sidebar → Logo says. T3's
  mark stays wherever it means T3, such as tool activity and Wrapped.
- **English only.** New text isn't translated, because regenerating the catalogs would conflict with every
  nightly. The i18n check fails as a result, and that is accepted.
- **This repository is public.** Keep private names, machine addresses and accounts out of pages, tests and
  commit messages.
- **The phone app is apart for now,** on its own branch.
