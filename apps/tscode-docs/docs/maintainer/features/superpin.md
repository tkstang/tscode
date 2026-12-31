---
title: "Superpins"
description: "Keep a fixed row in Superpinned while the usual row follows the work."
---

# Superpins

A [regular pin](pinned-only.md) changes where the thread lists. A superpin gives it a stable shortcut even as the ordinary row moves. Keeping the shortcut independent lets the user fold a whole category and still reach a few threads. See [Pin threads](../../consumer/thread-list.md#pin-threads) for the comparison.

A thread with both kinds of pin could appear twice in Pinned and again in Needs you. On the web it now has
one kind of pin at a time (dec_6ttwqaueomvp). A pin with a cape marks a superpin.
Thomas is trying four icons, so **Settings → TS Code → Sidebar → Superpins** offers Cape, Crown, Emblem and Solid pin, saved on
this device. The first icon had a red cape on both sides. It blurred at 12 pixels and red read as an error. Now all use the
text color, and rows draw them at 14 pixels, regular pins at 12.

- Choose **Superpin** in a row menu or **Superpin thread** in the header menu or command palette.
  **Superpinned** counts the fixed rows in this Space and disappears when empty. It follows Captains,
  above [Needs you](needs-input.md), including in lists that omit the tiles. Search has no headings.
  Click **Superpinned** to fold its copies and keep their count. The sidebar remembers the fold on this
  device. Keyboard jumps and range selection skip the hidden copies. The ordinary rows and the separate
  Superpins view keep their places (dec_4p25x3qgoflo).
- The usual row stays in its group, folder or the main list and follows the usual moves to Needs you,
  Working, Snoozed and Settled. A captain keeps its tile. Children list under the usual row only.
  Folding a group leaves the fixed row visible. Archiving hides both rows.
- Drag fixed rows among themselves to set their order across Spaces. **Pin** or dropping the usual row
  into [Pinned](pinned-only.md) converts the superpin. **Superpin** replaces a regular pin. **Unpin**
  removes either. Bulk Pin converts the selected superpins. Group pin and unpin actions skip them.
- One Undo restores a single thread’s previous pin kind and position. A drop that also changes
  the group offers no pin Undo. The client saves the destination pin before removing the old one.
  A refused conversion keeps the previous pin in view and reports the error.
  A following Mac refuses superpin edits before any server write.

Two accepted limits on slow connections remain. Bulk Pin can produce two Undo notices.
Unpin during a conversion the server then refuses can show “Unpinned” while the thread stays pinned.

## Superpins view

The superpin icon in the sidebar footer opens the ordinary list with just superpins and their children. It omits the fixed section.
It follows the current Space, machines and Filters. The dot counts waiting threads across Spaces. Search
still finds every thread. Unpinning the last superpin leaves the view open until you go back.
Starting a thread in a group or folder goes back to the full list, since this view shows no drafts.
As in a Space, [Pin group](pinned-only.md) skips the superpins under the heading. Rename, New subgroup and Move act on the whole group.

**A child is what the thread list nests under a superpin,** and nothing else (dec_ken67e5kd4lq in the `tscode` Meta). So it is in
the superpin's group, or both are in none, and it has no pin of its own. A [nest made by hand](thread-nesting.md) wins over
the thread that started it, and Detach breaks the link. The view first took every thread a superpin had ever started, at any depth
and in any group. A few superpins that start much of the work then listed most of the sidebar (2026-12-30).
**Agent call:** three cases stay simpler than the list on purpose. A thread started by a pinned one belongs to that pin, also
while it waits or works. One started by a superpin counts even where the list shows both under an older thread. And
groups count here with **Show groups** off, so that switch never changes who belongs.

Turning off nesting changes only the layout. Settled children stay out, but a superpin keeps
its usual place. Only the open view requests missing links, and never for a settled thread.

The iPhone keeps its existing pin rules and layout for now. The new section and conversions follow later.
On iPhone, **More › Superpins** uses the Chats list. As with [Metas](metas-view.md), More remembers the
page and its icon, without a waiting dot. The two pages share the launch reader and filter both the
current Space and **Working from all Spaces**. Threads nested or detached by hand on a Mac count here too: the phone
reads the shared [nests](thread-nesting.md) and can't change them. Search looks beyond the family in the current Space.
A draft opened from a group or folder returns to Chats.

## Why the second row is separate

The web client saves the ordered thread keys on this device. If another client pins a superpin,
the web list ignores that server pin before partitioning. Drawing the list never clears it.
An explicit Active reorder clears that server pin first, also for a neighbor whose position it has to write. Pinning a snoozed thread wakes it before reordering.
The sidebar takes the copies from the filtered Space before adding other Spaces'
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
