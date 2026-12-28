---
title: "Moving to a newer nightly"
description: "The steps to merge a newer T3 nightly into the fork, and what to check when Git finds no conflict."
---

# Moving to a newer nightly

When Thomas wants something in it, not on a schedule (dec_ogolgcbsb3g3). Never update T3 without asking him.

**T3 goes first, but only once the merge is ready.** T3's updater installs the newest nightly, not a chosen one, and
several come out a day, so a build made beforehand may not match what he gets. Its database moves one way, so T3
can't go back to match an older build. To keep the gap short:

- Do steps 1 to 3 on the newest nightly while he keeps working on the current one.
- Check each always-on Mac's background launcher first. The app updates the server but leaves an old launcher running, and T3
  refuses to update through one from before 6373. `ps -axo pid,ppid,comm | grep .t3/runtime/versions` shows it as the
  process whose parent is 1. `t3 service install` at the current version renews it, restarts the server and changes no data.
- Then ask him to update T3. TS Code's build for the older version stays in use meanwhile and says so. If something breaks,
  **View → Restore Bundled Frontend** always matches; he then has to pick the `ts-code` folder again.
- Read the version that was installed. If it is newer than the one merged, merge that tag too: it is a small step.
- Finish with step 4 and install the build. He picks nothing: the folder is the same one.
- With `local` among its arguments, that install also rebuilds the
  [browser side panel](features/side-panel.md#building-and-updating) if `~/Code/t3-side-panel` is there. See that it says so. A
  host name for this same Mac doesn't count.

1. `fork/dry-run.sh <tag>` shows what will conflict. The daily check does the same for the newest nightly, in the
   issue "Nightly dry run".
2. On a branch from `main`, `git merge --no-ff <tag>`. Resolve the conflicts in the merge commit and nothing
   else; each further fix is its own commit. Turn on `git config rerere.enabled true`. For a conflict that needed
   judgment, add a dated line under "## Ports" in that feature's page.
3. Go through `fork/port-review.sh <tag> <remote>/main`, where the remote is this fork. A clean merge proves little:
   - Change each new or changed setting and confirm it still does something you can see, also in what the fork
     replaced: the sidebar, split panes, Home and the voice panel.
   - Open each entry point it lists, such as the command palette, a menu or a shortcut.
   - Read the files both sides changed. Judge each new outside link.
   - Switch off every new or changed workflow of T3's, whatever starts it: some can write to issues or pull requests. See
     [Checks on GitHub](scripts.md#checks-on-github).
4. A successful Fork check for the branch's latest commit, an independent review, then merge into `main` with a merge commit, never squashed: the next
   update needs that history.

T3's own guide in `docs/user/custom-frontends.md` tells agents to rebase a fork. Don't rebase this one: `main` is
public, and merges are what keep earlier conflict resolutions.

When upstream ships its own version of a fork feature, decide which stays and remove the other in one commit.
