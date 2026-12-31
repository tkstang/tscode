---
title: "Sidebar Inbox"
description: "A focused list of requests and blocked threads in the open Space, and idle threads on request."
---

# Sidebar Inbox

The tray between Home and Captains replaces the thread list with the two things that can need a reply.
The aim is to work through them without seeing everything that is running or finished. This follows
the phone's Inbox (tscode decision dec_jhspoe4qwgfz). [Home's Inbox](home-inbox.md) still has
previews, unread results and other sections. The regular sidebar keeps [Needs you](needs-input.md).

## What counts

The list and tray see through the open Space’s [snooze](snooze-space.md). Elsewhere its held requests stay out of both, including in All.

- **Needs you** is called **Needs input** on the phone. It includes questions, approvals, subagent
  requests and guest messages. **Blocked** holds [requests inferred from a reply](reply-asks.md)
  (dec_ivd3v4sgkddl). Each heading, including each time range and Idle, folds independently on this device (dec_arc3iqs3crlx).
  Fold after counting and sorting so a click leaves filters, badges and order intact. Keyboard jumps and selection follow only the visible rows. **Quickest first**, the order it starts with, splits Blocked by the time of each thread's most urgent
  need (dec_dczjdx7apvsv, [what a blocked thread needs](reply-asks.md#what-a-blocked-thread-needs)), "no rush" last in
  each. The menu above the list also offers the agent's last message, his last message and name, which order the rows
  within each section (dec_zapobhrg77ov). The buttons show one kind of need. The order is kept per device, the kind
  until a reload. Neither section borrows the regular sidebar's folders, pins, groups or sort.
- **Show idle threads**, in the filters and off by default, adds an **Idle** section at the end: open threads in the
  same Space and machines that are not working, snoozed or settled and need nothing (dec_zapobhrg77ov). Before it, an
  Inbox couldn't show an open thread unless it was blocked. A blocked thread left out above, such as a guess in All,
  lists here, so none goes missing. The visibility switches apply to it. It never counts on the tray, and it goes
  while the buttons show one kind. Quickest first orders Idle by the latest agent message, newest first.
- The tray counts real requests on every machine, before filtering. Inbox's Space dots and menu
  count them on selected machines. Only the Blocked heading counts guesses. Hidden items that
  need a reply still appear (dec_qaklr4zcd3ht). Settled, snoozed and archived threads stay out.
- Inbox and the thread list share one Space. A pick in either shows in both, and a pick in Inbox
  keeps Inbox open (dec_colr36n62z4a). A project filter that matches no Space shows every Space in Inbox, so it
  can't hide a request. **Show only** and the [Every Space](every-space.md) switches apply to the
  thread list alone (dec_yaygzmsxodlc).
  The machine filter lasts for the session. Search includes non-waiting threads inside the same
  Space and machine filter, respecting the ordinary visibility switches.
- The switch to show Blocked is shared with the rest of the Mac (dec_ic3qo4xnb7wc). All
  shows blocked threads whose reply says what they need, and captains. The rest are guesses from the wording, which an
  Inbox preference includes. Thomas chose this once agents stated their needs (dec_wwdgrewtzp4m, 2026-12-27); it was
  captains only. The phone follows the same rule.
  The Mac already checks replies in the background, so this preference changes which results list.
- Click the row to answer in the thread. Right-click replaces long press. Settle, Snooze, selection
  and Undo use the normal Mac controls. A dismissal and its Undo apply only to that reply.

## Integration and checks

The heading wording, tooltip and keeping Inbox open across Home and Settings are Mac choices.
The list and Captains share one view in `sidebarViewStore.ts`. The view resets on reload.
A fixed Space window has neither button. The Inbox uses the all-Spaces partition in `Sidebar.tsx`,
the phone's section and badge helpers extracted into `tscode-shared/src/mobileSpaces/inboxSections.ts`,
and the regular thread row with dragging, nesting and the inline answer disabled. Keep the order
for keyboard navigation and range selection tied to the rows actually shown.

After a port, pick a Space in each list, switch through Captains and search, then answer or
snooze a request. Check that the Space follows both ways and the counts change.
Try a hidden request and a blocked reply in the same Space. Dismiss the latter and undo it.
Check the tray beside both update buttons at minimum width.
