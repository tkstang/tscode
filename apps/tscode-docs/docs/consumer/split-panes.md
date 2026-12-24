---
title: "Split panes"
description: "Open up to six threads side by side, arrange and resize them, and get back to one thread."
---

# Split panes

A split shows two to six threads at once in a grid. T3 saves it, so clicking any of its threads in the sidebar brings the whole split back with that thread focused. A thread in no split shows alone.

## Open a thread beside this one

- **Drag it.** Drag a thread from the sidebar or the command palette onto the chat, above the message box. A preview shows where it will land. Several selected threads or a group's heading work too.
- **⌥-click it.** Hold ⌥ and click a thread in the sidebar. It takes half of the focused pane: to the right, or below when the pane is taller than it is wide. If only the other way fits, it goes there.

## Open several threads at once

Right-click one of these and choose **Open N threads as split**:

- several selected threads
- a group's heading, or several selected headings
- the **Needs you** or **Working** heading, where ⌘-click opens the menu too

With more than six threads, the item reads **Open 6 most recent as split**. A group's settled and snoozed threads are left out. Up to three threads sit side by side, and more go in two rows.

## Start a new thread beside this one

Press ⌃⌘N on a thread. A new thread opens in half of its pane, in the same project and group, ready for you to type. If you focus another pane before sending, click the new one to go on writing. On a thread you haven't sent yet, the keys ask you to send it first. If there is no room, a notice says so. In a narrow window the new thread opens by itself.

To change the keys, see [Shortcuts and settings](shortcuts.md).

## Arrange the panes

Drag a pane by its title, or the focused pane by the small grip at its top center. The preview tells you what a drop does:

| Preview | Where you drop | Result |
| --- | --- | --- |
| **Split left**, **Split right**, **Split up**, **Split down** | Near a pane's edge | Halves that pane |
| **New column**, **New row** | Right at the edge | Adds a full pane there |
| **Show here** | The middle of a pane | Replaces that pane's thread, or swaps the two if both are in the split |

To resize, drag the line between two panes. Double-click it to even out that row or column.

## Focus one pane

Click anywhere in a pane to focus it. A colored bar along the top marks the focused pane. Only that pane shows the right panel and terminal. Opening a diff or file from another pane focuses that pane first.

## Show one thread for a while

Each pane has three buttons at the end of its header:

- **Expand pane** shows it alone. **Back to grid** returns to the split.
- **Collapse grid** ends the split and keeps this thread. **Resume grid**, in the same place, brings the panes and sizes back for 60 minutes.
- **Close pane** takes the thread out of the split.

## Good to know

- A thread can be in only one split. Opening it in another takes it out of the first.
- Dropping a thread on a message box attaches it to that message instead of opening it.
- A split of the **Working** threads does not update itself: finished threads stay, and new ones do not join.
- A small window may have no room for six panes.
- Splits do not show in a narrow window or in a Space's own window. They stay saved.

How it works: [Split panes](../maintainer/features/splits.md)
