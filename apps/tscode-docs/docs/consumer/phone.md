---
title: "The phone app"
description: "What the personal iPhone app adds to T3's own: Spaces, Needs you, Blocked threads, Captains and Metas, and what it needs to work."
---

# The phone app

TS Code is a personal version of T3's phone app. It adds the parts of this desktop app that help you see which
threads need you.

It is a test build for iPhone and is still being set up. It isn't publicly available: there is no App Store page or
download. This page describes what the test build contains, and that may change.

In **More › Settings**, look under **TS Code** for Needs you, Metas, Spaces, Live voice and App icon.

## See what needs you first

On an iPhone with the **Inbox** tab, threads with a question or an approval are listed there, and keep their place in
**Chats**. Otherwise they are listed under **Needs you**, above your pinned threads. The ones in the Space you are
viewing come first, then **Other Spaces**. If you group the list by project folder, it keeps the folders and has no
**Needs you** section.

A thread is also listed there, marked **Blocked**, when its finished reply asks you for something. If that is wrong,
press and hold the thread and choose **Not blocked on me**. To bring the mark back, choose **Restore Blocked**. See
[Needs you](needs-you.md) for how this works on the desktop.

When the reply says what it needs, the mark says so instead: **Approve**, **Decide**, **Do** or **Review**.

If a report only lists what other threads need, its **Blocked** mark clears once you’ve answered or settled
every listed thread. The phone needs a current, complete list of open questions to confirm that. A new
question can bring the mark back.

## Work through your Inbox

On an iPhone with the **Inbox** tab, questions and approvals come first. Below them are the threads that asked in a reply,
the quickest first, with what they need under the title.

- Tap **Approve**, **Decide**, **Do** or **Review** above the list to see only those. Tap it again for all.
- Tap a heading to fold it.
- For another order, tap the filter button and choose the agent's last message, your last message or name.
- To see the rest of what is open too, turn on **Show idle threads** there. They list last.

## Answer one question at a time

Tap **Go through all** in the Inbox. If you picked a kind, you’ll stay with that kind until you leave.
Tap an answer to send it, or swipe left to leave the question open.
Swipe right to go back. **Open thread** shows the conversation, and Back returns you to the question.

Needs you answers from one thread go out together when you finish them, move to another thread or reach the end.
Picks from the panel stay selected until you tap or edit them here. **X sends what you’ve typed here too.**
Switching apps keeps unfinished words for later. If the question changes while you type, you can copy
your old words and answer the new version. The old words won’t go out on their own.

To add a note to a Needs you or Blocked answer, type it before tapping an option. The option goes first,
followed by your note. T3 forms wait until you’ve seen every field and offer notes where supported.
You can send a correction as a new message afterward.

At the end, go through the open questions again. If a send fails, retry or keep your answers while the app runs.
Leaving puts a failed correction after any text in that thread’s message box. If a send takes more than
ten seconds after you close, you can leave while it finishes. Check the thread before trying again.
**Send again** repeats the same message. If a question in it changed or closed, check which answers
arrived before answering the remaining questions afresh.

## Switch between Spaces

Tap the Space name at the top of the list, which starts as **All Spaces**, and pick one. The numbers count
questions and approvals. Your choice on the phone doesn't change the one on your Mac.

## Start a chat in a Space

Pick a Space and tap **New chat**. Choose one of its projects or tap **Show all projects**.
If the Space has no projects on your phone, you see all projects right away. With **All Spaces**
selected, New chat works as usual.

If the machine has **Thread groups** on, tap **Group** to choose a group or **No group**.
Check **Lands in** before you send. A group can put the thread in a different Space from its project.

If your Space is missing, change the project or group, or tap **Add this thread**. You’ll see
the Space under **Lands in**. Tap **Remove this thread** to undo that choice before sending.
The phone adds the thread once it’s created. If the addition fails, press and hold the new
thread and choose **Organize › Add thread to Space** to check or add it yourself.

**Add _project_ to _Space_** adds the whole project immediately. Both kinds of change need a
connection and the [write token](#get-your-spaces-onto-the-phone).

## Add or remove a project, group or thread

Press and hold a thread, or tap its title in an open chat. Under **Organize**, choose **Add thread to Space**
or the project by name. For a group, press and hold its heading and look under **Organize**.
A lone choice appears directly. On a project heading, the Space choices are always on the first menu.

Tap a Space to add the item. A check means you added it directly. Tap a checked Space to remove it.
A thread can still appear there through its project or group. Unspaced and Automations fill themselves.

Choose **New Space…** at the end of the list and enter a name to create a permanent [Space](spaces.md)
with this item in it. **Creating a Space from a group moves the group out of its other Spaces.**
Adding the group to an existing Space keeps it in the others. The phone stays in your current view.
Use your Mac to rename, restyle, reorder or delete Spaces.

Changes to Spaces, hidden items, superpins and group nesting need a connection and the
[write token](#get-your-spaces-onto-the-phone). If the service is offline, the phone keeps showing
its last copy and saves no changes for later. If a Mac has unsent edits to the same list, it asks
which copy to keep. Choosing **Use mine** on that Mac drops the phone’s change.

## Manage a thread

The list and the chat title offer the same thread actions. **Pin**, **Snooze** and **Settle** are on
the first menu. **Organize** holds **Regenerate title**, group changes, project moves and **Arrange threads**.
Open **More** to continue on another machine, start a thread on the same branch, copy the thread or
its ID, share with a guest or change auto-settle behavior.

- **Superpin** keeps a copy at the top of Pinned in Spaces that include the thread, even after you
  snooze or settle it. **Unpin** normally removes both kinds of pin. If the Spaces service is offline or you
  only have a read token, ordinary pins are removed and superpins stay. **Undo** restores only the pins removed.
- **Last** repeats the last custom wake time you picked on this phone, until that time passes.
  Threads, groups and individual questions share it.
- **Mark read** clears the unread mark without opening the chat. **Mark unread** puts it back.
- **Hide thread** or **Hide project** on a project heading offers **Undo**. Later, turn on **Hidden threads**
  or **Hidden projects** in **Filters**, press and hold the item and choose **Unhide**.
  Hiding, archiving or deleting the open thread takes you back to the list.

## See just your superpins and their children

Open **More › Superpins**. You’ll see your superpinned threads and the open threads nested under them.
A thread in another group, or pinned by itself, isn’t one of them. While your Mac shares its Spaces, threads you nest or
detach there by hand move in or out here too, the next time you open the app. The Space and filters are
the ones you chose in Chats. Search still finds other threads in that Space. Tap **Chats** to return to the full list.

## Choose what the list shows

Tap **Filters** to change:

- **Requests from other Spaces**, which is on at first.
- **Blocked**: **Off**, **This Space and captains** (the first setting) or **All Spaces**. In All Spaces, the first
  setting lists captains and threads that say what they need. The last one adds guesses from the wording.
- **Hidden projects**, **Hidden threads** and **Automations**, which are off at first.

**Reset filters** puts them all back.

## Answer the questions agents leave open

An agent can leave a question and go on working. **Needs you** opens above the message box. To start with just one line,
choose **Folded** in **More › Settings › Needs you**. Tap the line to open it or the down arrow
to fold it. The phone remembers your choice for that thread.

A new panel waits while you type or an approval needs your attention.

When a reply lists other threads under **Needs you**, their open questions follow this thread’s own
questions in the order listed. Tap a thread’s name to open it. Your answer goes straight to that thread.
If the phone hasn’t loaded it yet, tap **Open this thread to answer**.
Questions appear and disappear as those threads ask for help or get answers. The list stays through ordinary
replies until another reply ends with **Needs you**. **Needs you: nothing** clears it.
Other threads under a lead start folded.

Pick an option to move to the next question, or use the arrows to go back and forth.
**The last pick sends immediately**, even for a single question. Each thread gets its own answers as soon as
you’ve picked an option for every open question in that thread. If another question arrives while **Sending…**
shows, answer it to send all the picks together.

Tap **In your own words** to write an answer. Use **Send** for written or partial answers. It sends one message
per thread, including picks in folded threads. You can keep answering while another thread is sending.
If a send fails, the warning appears with that thread’s questions. **Send** leaves out answers T3 hasn’t confirmed.
Check the thread before using **Send again** for those answers. The **✕** dismisses a question without telling the agent.

To set it up, open **More › Settings › Needs you**, tap **Switchboard address and token**, and enter the address and a reader token
made for this phone. If the phone offers to save a password, choose **Not Now**.

**Save** checks the connection. **Connected** tells you how many questions are open. If the phone can’t reach
Switchboard, check Tailscale. **Save anyway** keeps the address and token for when you’re back online.

## Answer in chat

When a reply ends with **Needs you**, picking an option for every question sends your answers immediately.
Use **Write in** for your own words and **Send** for written or partial answers.
If the phone can’t check Switchboard, you can still press **Send**.
**Edit first** adds the preview after what you’ve typed in the message box. Further picks wait for you to send.
**Send from here instead** lets you return to the card without clearing the box. If you changed the model
or permissions, send from the message box to apply them.
Open questions take the card’s place. Tap the hand under an older reply to see what it needed.

An item that starts with a thread link naming both the machine and the thread is read-only on the card.
Once Switchboard responds, it leaves the card. Tap the hand below the reply to read it again.
A link later in a sentence is just a mention. You can still answer that item on the card.

On T3’s own question card, the last single-choice pick also sends immediately. **Type a note before your last pick.**
Use **Submit** for notes, typed answers, attachments or a question that lets you select several options. If you see
**Close and reply in text**, it asks the agent to wait and moves your words and attachments to the message box.
Questions that need an exact choice keep their usual controls.

## Send one message to several threads

Select threads and choose **More actions › Send message**. Or press and hold a group heading and
choose **Send message**. A group includes its listed threads even in folded sections. It leaves
settled and snoozed threads alone. Selecting a settled thread yourself reopens it when you send.

Type your message or start a skill with `$`. Check the names and machines, then tap **Leave out**
beside anyone you want to skip. The list explains why a thread can't receive the message. Tap
**Send** once. Each thread keeps its model, and a busy thread queues the message.

Check the result beside each name. **Retry** sends only to failed threads. If a send says
**not confirmed**, check the thread first. If the sheet is already closed when a send fails or
goes unconfirmed, tap **Open** in the alert to see the results. You can also choose **More actions ›
Resume message** in selection mode. Closing the sheet keeps unfinished messages and clears a
completed message and its exclusions. **New message** starts over.

## Send one message to several threads

Select threads and choose **More actions › Send message**. Or press and hold a group heading and
choose **Send message**. A group includes its listed threads even in folded sections. It leaves
settled and snoozed threads alone. Selecting a settled thread yourself reopens it when you send.

Type your message or start a skill with `$`. Check the names and machines, then tap **Leave out**
beside anyone you want to skip. The list explains why a thread can't receive the message. Tap
**Send** once. Each thread keeps its model, and a busy thread queues the message.

Check the result beside each name. **Retry** sends only to failed threads. If a send says
**not confirmed**, check the thread first. If the sheet is already closed when a send fails or
goes unconfirmed, tap **Open** in the alert to see the results. You can also choose **More actions ›
Resume message** in selection mode. Closing the sheet keeps unfinished messages and clears a
completed message and its exclusions. **New message** starts over.

## Sort the list, or hide its groups

In **Filters**, under **Order**, choose **Agent's last message**, **Your last message**, **Name** or **Your own order**, which is
how you arranged it. Threads you pinned stay on top, under **Pinned**. The rest of their groups stays in the list below. Turn off **Show groups** for one plain list. The threads stay in their
groups, and you can turn it back on at any time.

Press and hold a group heading to **Mark all as read** or **Settle finished**. These act on the
group’s own threads in the current list, including folded ones. **Show only this group** narrows
the list until you tap **Show all**, change the Space, project or machine, or restart the app.

In **Pinned** or **Active**, open a group’s **Organize** menu. **Put inside** and **Take out** change
which headings fold together. They leave Space membership alone. Groups go two levels deep.
**New subgroup…** moves the threads you pick into a new group inside this one. Give it a name
that isn’t taken and leave at least one unsettled thread behind. The new group joins every
Space that lists the outer group. Tap the outer heading to fold both levels.

## Check your captains

Open **More › Captains** to see the latest report from each open captain across Spaces. Tap a preview to see
when it was written and the threads it links to. Threads waiting on you come first. Tap a captain’s name
or a linked thread to open its chat. See [Captains](captains.md).

## Find the threads of a Meta

In **More › Settings › Metas**, tap **Metas address and token**. Save the reader’s HTTPS address and a reader token
made for this phone. It can read all your Metas and their files. **Forget both** removes the connection.

In thread lists, a small icon after the name tells you what the thread leads. Layers mean a portfolio,
infinity an area, a target a project and a rocket a mission.

Open **More › Metas**. Tap a Meta to open the thread that leads it, or the arrow to see what’s under it.
A gray Meta tells you why there’s no thread to open.

**By Meta** lists the threads under their Metas. **By group** keeps your own groups. Tap **N started** to hide
or show the threads those agents started. The Space and filters are the ones you chose in Chats.

## Get your Spaces onto the phone

Your Mac and phone share Spaces through a private service you run. Sharing starts off.

1. In the desktop app on your Mac, open **Settings › TS Code › Spaces** and choose **Edit** under
   [Share Spaces between your Macs](spaces.md#share-spaces-between-your-macs). Enter the service's full `https://` address,
   ending in `/spaces`, and the write token, and choose **Start editing**.
2. On the phone, open **More › Settings › Spaces**, or tap the Space name and then **Space sync**. Enter the same address as
   the **Snapshot URL**. Use the **read token** to view Spaces only, or the **write token** to change Spaces,
   hidden items, superpins and group nesting across devices. Tap **Save Space sync settings**.

Already connected? Tap **Edit** to replace your token. The phone checks the address and token before saving.
The Spaces row in Settings shows which token works.

The Mac sends permanent Spaces, their members, project paths, grouping settings, hidden items and rules,
the Automations Space setting, superpins and which groups sit inside others. Temporary Spaces and the selected Space stay on the device.
Only use a service you trust. The desktop profile saves the write token.

**Off** stops updates on that Mac and leaves the shared copy available to your other devices. **Disconnect** in Space sync removes the phone's connection.

If the service can't be reached, the phone keeps using the last Spaces it received. Without Space sync, you still
have **All Spaces**, **Needs you** and **Captains**.

## Talk to your threads

This is new and has not been tried on a real phone yet. Open a thread and tap the waveform by the message box to talk about
that thread, or tap **Voice** above the thread list to talk about all of them. Ask what needs you, hear a thread, or say
what to send.

- **Messages go at once.** The card shows the threads, and the full text of the latest. Before it starts a thread or runs a skill, voice
  asks you first.
- **Leaving the app ends voice.** It never listens in the background.
- **After it reads you a thread, it waits for you to speak** before it sends anything.
- **Hidden threads stay out** unless they need you: a question, an approval, or a reply that says what it needs. Without Space sync, **Voice** only brings up threads that need you.

The first time, it asks for a key endpoint and a voice token. Change them in **More › Settings › Live voice**. [Voice mode](voice.md) explains both, and what is sent to
OpenAI.

## What it needs

- An iPhone with the test build installed.
- T3 running on each machine you want to reach, paired directly with the phone. In **Add environment**, paste the whole
  pairing link into the address field, and the code fills itself in.
- The Space sync service, if you want your Spaces.

## What it leaves out

Keep T3's official phone app for push notifications. The test build also has no hosted sign-in, widgets, sharing
into the app from other apps, or automatic updates. Dictation and read-aloud are
T3's own and work as usual.
