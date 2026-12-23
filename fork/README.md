# Thomas's custom T3 Code

This branch follows upstream. The custom web client is on its own branches, one set for each T3 nightly, and
this page is the stable way to find them.

**The build:** `tkstang/custom-<nightly>`, where `<nightly>` is the number at the end of the version in
**About T3 Code**. Find the newest in
[the fork's branches](https://github.com/tkstang/tscode/branches/all?query=tkstang%2Fcustom-). Its
`fork/README.md` lists every feature by purpose, with a page for each, and explains the branches, the scripts
and how to move to a new nightly. As of December 2026 that is
[custom-6683](https://github.com/tkstang/tscode/blob/tkstang/custom-6683/fork/README.md).

Read it before changing, building or upgrading anything. Pages differ between nightlies, so use the ones on
the branch that matches the installed version.

## Check which code you are on

The examples assume a remote named `fork` that points to `tkstang/tscode`.

```sh
git remote get-url fork
git ls-remote --heads fork 'refs/heads/tkstang/custom-*'
git worktree list
git status -sb
git describe --tags --abbrev=0 --match 'v*nightly*'
```

A feature branch leaves out the other features. A newer branch tip says nothing about what a running desktop
has loaded; the build folder's `BUILD-INFO.txt` does.

## Preview or load it

The official desktop supplies the bridge and server; only the web client is custom. See
[the loader guide](../docs/user/custom-frontends.md) and
[development setup](../docs/operations/00_development.md) at the release you run.

- **Live preview:** from the build's checkout, `vp run dev:web`, or `vp run dev:web --share` for a trusted
  tailnet. Open the printed URL with **View → Use Custom Frontend…**. For a remote one, compare the fingerprint
  with the one in the terminal first: the page runs with the desktop's permissions.
- **Local build:** choose its `dist` folder in the same menu.
- **Back to stock:** **View → Restore Bundled Frontend**.

## Keep this page when syncing upstream

Merge upstream into this branch. Resetting it, or choosing **Discard commits** on GitHub, would delete this page,
and the links to it would break.
