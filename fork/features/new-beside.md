# New thread beside this one

Branch `tkstang/new-beside-<nightly>`, cut from the combined `tkstang/custom-<nightly>` because it builds
on [splits](splits.md) and Home's shortcut setting. Edits in upstream-style
split files are marked `custom: … (tkstang/new-beside)`. Decisions live in the `custom-t3` Meta.

**Why.** Thomas wanted a shortcut on 2026-12-13 that opens a new thread next to the current one, as a split
view, to start something related without leaving it (approved 2026-12-24, dec_r4mshj4veaqh).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and ask
> Thomas. When they agree, record the new decision and update this page in the same change.

## Behavior

- **⌃⌘N** on a thread opens a new thread in half of its pane: to the right, or below when the pane is taller
  than wide, else the other way if only that fits. It is in the same project and group, and its composer has
  the focus. It starts on the same machine; with T3's load balancing on, T3 may move it, as any new thread.
- In a grid it splits the focused pane. With six panes or no room it says so and opens nothing.
- **The new thread is a pane before it is sent.** Sent, it stays there as the thread it became.
- While another pane has the focus, its pane shows the text written so far. A click goes on writing.
- Closing the pane, or collapsing the grid to the other one, keeps what was written, in the sidebar.
  Discarding it closes its pane; if it had the focus, the next pane takes it.
- On a thread that isn't sent yet the keys say to send it first: T3 reuses one empty draft per project and
  group. Pressed on the thread again, they open that draft while it is empty, and another once it has text.
- An unsent thread can be dragged to another place in the grid, but not into a message.
- In a narrow window, where splits are off, the new thread opens by itself. In a Space's own window, which
  has no splits, the keys do nothing.
- **The keys can be changed** in Settings › Custom T3 › Home, on this device. The default gives way to a T3
  keybinding on the same keys; chosen keys win over one.

Agent calls, not decided by Thomas: the keys. ⌘N is T3's new thread, so this adds Control. ⌘\, the usual split
key, fills passwords in 1Password. Nothing in T3, macOS or Thomas's Hammerspoon setup uses ⌃⌘N.

## How it works

- A draft already has the id its thread will get, so the split holds that id from the start
  (`draftPane.ts`). Choosing another machine for the draft changes its environment, and the pane follows
  when the main window shows the draft.
- The shortcut leaves the place it wants in `draftPane.ts`. The route of a draft in that project and group
  takes it before the first paint, since only then is the draft's id known. It is not in the split store,
  where every write saves this window's splits over another window's.
- An embedded chat can't be a draft in T3, which is why the pane shows only the text while it isn't focused.
- `usePaneLifecycle` never reads a draft from the server, where it doesn't exist yet.
- `discardComposerDraft` closes the pane first, so the split can pass the route on.
- Known limit: T3 forgets an older draft whose text was cleared when the page reloads, so its pane closes.
- A draft alone still takes no dropped or Option-clicked threads.
- `CustomShortcutRow.tsx` is the settings row it shares with Home's shortcut.

## Base and upgrade

Port it last. It edits `SplitWorkspace.tsx`, `SplitSecondaryPane.tsx`, `SplitLifecycle.tsx`,
`SplitDropOverlay.tsx`, `HomeSettingsPanel.tsx`, `settingsSearch.ts` and upstream's
`lib/discardComposerDraft.ts`.

Upgrade checks in the combined app:

- Press ⌃⌘N, write something, click the other pane and back, then send. The pane stays, and becomes the thread.
- Check that ⌃⌘N still does nothing else in T3 (`fork/port-review.sh` lists changed shortcuts).

## Ports

None yet.
