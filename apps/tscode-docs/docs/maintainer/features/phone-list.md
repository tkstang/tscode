---
title: "The phone's thread list"
description: "How Needs you, Working, Spaces and Captains behave in the iPhone app, where it differs from the Mac."
---

# The phone's thread list

The phone reads its Spaces from [Publish Spaces](mobile-spaces.md) and picks its own. This page is on the
phone branch.

## The iPhone's screen

The iPhone has a layout of its own (`usePhoneNavigation`). The iPad, Android and iPhones without Liquid Glass keep
T3's tabs, with the chips above the list and **Needs you** in it, as described under
[The other layouts](#the-other-layouts).

- **Chats** is the whole list. A thread that needs the user keeps its place there, and a group shows how many of its
  threads do.
- **Inbox** lists what needs the user: questions and approvals first, then Blocked. It is the same list component with
  other rows, so swipes, Select and Undo work in it. It shares its Space with Chats, so changing it in one changes
  both, and has an environment filter of its own. Its count covers questions and approvals in every Space, so a request
  outside the chosen Space still shows on the tab, and as an indigo dot when a Space holds it. Blocked isn't counted,
  because it is a guess. Under All Spaces it lists captains and the threads whose reply says what they need, as on the Mac
  (dec_wwdgrewtzp4m), unless its Blocked filter says All Spaces, which adds the guesses. A
  search from it looks through every thread of the Space and environment chosen there. Project folders are a Chats layout and never apply here.
  Tapping a heading folds its section. The count stays, and the phone remembers each heading's
  choice. A new question doesn't unfold it, so the count is what shows it.
- **What a Blocked thread needs** follows the Mac ([reply-asks.md](reply-asks.md#what-a-blocked-thread-needs)): one icon
  and label for the most urgent need, on every row. In the Inbox its words are under the title, without the kind, which the
  label says. Blocked is split by how long each needs, the quickest first. Buttons for one kind show when
  there are two kinds or more, and that choice lasts until the app restarts.
- **Order** is in each page's filters, not above the list as on the Mac, because Thomas found too much at the top. Chats has
  Agent's last message, Your last message, Name or Your own order, the default; the Inbox has the first three and Quickest
  first, its default (dec_zapobhrg77ov). Each is kept on the phone. The rules are the Mac's
  ([sidebar-sort.md](sidebar-sort.md)): only the main list of Chats changes, groups keep their own order above the other
  threads, and in the Inbox each section is ordered inside. **Move up** and **Move down** are off in the Inbox, and in Chats while the list is in another order or shows
  no groups. Neither these nor the next two color the filter button, and **Reset filters** leaves them.
- **Show groups**, in the filters of Chats and on by default, lists every thread by itself when off. `useThreadList.ts` builds the
  list from copies without a group and gives the rows their real threads back, so menus still know the group.
- **Show idle threads**, in the Inbox's filters and off by default, adds **Idle** at the end: open threads of the chosen Space and
  environment that aren't working or snoozed and need nothing. A Blocked guess that the Inbox leaves out isn't marked on the phone, so it
  lists there like any other, unless it is hidden. Idle is never counted and goes away while one kind of need shows.
- **More** opens Captains, PRs, Usage and Settings in place, and takes the icon of the page chosen. From another tab, one
  tap goes back to that page and the next shows the choices. Pages hidden in **Settings → Navigation tabs** are not
  offered.
- **Voice** about every thread is a button beside New chat. The voice card shrinks while More is open, because it would
  cover the choices, but never while a message waits to go.
- **The title** is the Space. A tap lists the Spaces and a sideways swipe moves one. What the connection is doing goes
  under it. T3's title would replace the name.
- **The filter button** holds what the chips held, and Select. It is blue while a filter is on.

**Superpinned threads** share a `/superpins` document beside Spaces
(`mobileSpaces/superpinSync.ts`). Chats lists them at the top of Pinned in the Mac's order, in any Space that holds them,
and also when they are snoozed or settled. A thread keeps its row in its group or project folder, in Working and in the
shelves; an ungrouped one that would only repeat right below shows once. Servers send only their newest settled threads,
so the phone loads an older superpinned one by itself. With the write token, **Superpin** adds a copy.
**Unpin** removes ordinary pins independently of the shared write. If the shared write fails, show
the reason alongside Undo for the ordinary pins.
Undo restores only superpins removed by this write, in their last shared order. After a lost reply,
the service must acknowledge the phone’s send for Undo to claim the change.
The last good list stays through a failure. A publisher without the document means there are none.

**Menus** use one thread definition for the row and the open title. On iOS, an inline section
counts against the native menu depth. Keep **Organize** at the root between inline sections so
the third level can list Spaces or groups. **More** sits inside an inline section, so its
**Auto-settle behavior** action opens a dialog. Follow [Sidebar menu order](menu-order.md) for lone choices and project headings. Select and relative moves need the list. Each row
subscribes to its own checkmarks and pin status. A focused chat takes the action notice from
the list. Measure it with the dismissed questions so approvals leave it room above the composer.

**Show only this group** belongs to the current view. Show the exit even if the last matching thread
leaves. Changing scope or restarting clears the choice. **Mark all as read** and **Settle finished**
use loaded members across sections within the current page’s visible keys, including the Metas
page’s filter for started threads. Recheck the live group and its waiting threads before
settling. Meta headings stand in for groups and never receive nesting or Space edits.

iOS 27 closes the search field without saying so, and its text keeps filtering the list. Tapping Chats or Inbox
clears it.

## Needs you and Blocked

Requests in the selected Space come first. By default the phone checks completed replies in the selected Space and in
captains for Blocked, and in All it checks every open thread, captains first. While voice about every thread runs, it checks them
all too. Nothing it read is kept over a restart, only dismissals. A read is bounded by the server: 40 to 95 KB for sample threads
with 2 MB of messages (2026-12-27), three at a time, so about 60 open threads cost 2 to 5 MB after each fresh start.
**Blocked** in the Inbox's filters changes that. Long-press a
Blocked row to dismiss the mark for this reply. Undo is local to the device. Opening the Space list also retries
incomplete checks. Counts there cover explicit requests.

**Swiping between Spaces.** Thread rows use the sideways swipe, so Spaces take it in two other places: the title, and a
strip of dots above the tab bar. One swipe moves one Space. Tapping a dot opens that Space. As on the Mac, dots are gray,
indigo while the Space has a question or an approval, and the open Space sits in a box with its icon or color. Blocked
does not color a dot, because it is a guess, and the All dot stays gray. **Dots above the
tab bar**, in the Space list, hides them on this phone. The undo message, selection mode, search and More take their
place.

## The other layouts

**Needs you** sits above pinned threads. **Filters** controls other Spaces, hidden projects and threads, automations and
Blocked. Tap the heading to close or open it. It opens by default, shows its count either way and the device remembers the
choice. A **Threads** heading marks where the section ends. Requests from other Spaces come under **Other Spaces**.

## Working, Captains and the rest

**Working** follows the Mac's rule ([working-shelf-slots.md](working-shelf-slots.md)): every working
thread in the selected Space waits there, pinned threads and group members too, as flat rows. It sits
above Snoozed, starts closed and appears only while something works. A thread that needs the user never
waits there. T3's own app leaves pinned and grouped threads in place, so its Working can stay empty.
**Working from all Spaces**, in the filters, adds the threads working in other Spaces under **Other Spaces**, by the
Mac's rule ([every-space.md](every-space.md)). It starts off, and it colors the filter button. **Move up** and **Move down** count neighbours the
list does not show, such as a pinned thread away in Working, so a move can need a second tap.

Project folders retain their existing layout, without Needs you or Working. Use All to load older settled history.

**Captains** lists open threads whose title starts with `[Capt]` or `[Captain]` across Spaces on the selected machines.
Tap the title for chat or the preview to show the report’s time and linked threads. The first report starts open.
Threads waiting on the user come first, then the others in report order. The [Mac and phone](captains-list.md#ports)
share the rules. A Space grants no access to a machine.
