---
title: "Superpins"
description: "Keep a thread at the top of Pinned while its usual row follows the work."
---

# Superpins

A regular pin can move to Working. **Superpin** keeps one
thread in a fixed place while its usual row still moves (dec_iahiy7oxh6tw).

- Right-click a thread and choose **Superpin**, or use **Superpin thread** in its header menu or the
  command palette. Drag superpins among themselves to set their order across Spaces.
- A grouped thread keeps its group row, unless its only other row is a plain one in [Pinned](pinned-only.md). Folding the group leaves the superpin
  visible. A thread without a group lists its nested threads under the superpin, and has no other row
  while it is idle.
- Needs you, Working, Snoozed and Settled keep their own rows. A project folder keeps the usual grouped
  thread. A superpin follows the open Space and the sidebar filters. Archiving removes the row from view.
- **Unpin** clears both kinds of pin. Undo restores the kinds and order the thread had before.
  An existing regular pin remains in effect until unpinned.

## Why the second row is separate

The custom client saves the ordered thread keys on this device. Superpin alone never writes a regular
pin to the T3 server. The sidebar takes the copies from the filtered Space before adding other Spaces'
waiting and working threads. Only the usual rows participate in group outlines and section drops.

The copies have their own drag context and keyboard row IDs. Opening, selecting or answering either
row acts on the same thread. Jump shortcuts visit it once. A settle sweep uses the rows under the
pointer, since jumping past a duplicate could settle unrelated threads.

A Mac that [shares its Spaces](mobile-spaces.md) sends up to 200 scoped keys in order to `/superpins`. The first
upload needs a nonempty list. Removing the last one saves an explicit empty list. Losing the storage
key never clears the remote copy. A [following Mac](follow-spaces.md) reads the same document and
refuses edits, including Undo. A phone with the write token edits the same ordered list. Both clients restore
a removed key before its first surviving successor on Undo. A regular pin still belongs to the
thread’s T3 server. If clearing it fails, the phone tries to put the superpin back.
If the shared service refuses the change, the phone still removes the regular pin and offers
Undo for that change alone.

## Check after an update

Run `superpin.browser.test.tsx` and the Spaces and service tests. In the app, drag two
superpins, reload, then rename and unpin from each copy. Check a folded group, a running thread and a
Space that excludes it. Try Undo after a bulk Unpin.
