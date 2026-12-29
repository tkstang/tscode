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

## Work through your Inbox

On an iPhone with the **Inbox** tab, questions and approvals come first. Below them are the threads that asked in a reply,
the quickest first, with what they need under the title.

- Tap **Approve**, **Decide**, **Do** or **Review** above the list to see only those. Tap it again for all.
- Tap a heading to fold it.
- For another order, tap the filter button and choose the agent's last message, your last message or name.
- To see the rest of what is open too, turn on **Show idle threads** there. They list last.

## Switch between Spaces

Tap the Space name at the top of the list, which starts as **All Spaces**, and pick one. The numbers count
questions and approvals. Your choice on the phone doesn't change the one on your Mac.

## Add or remove a project, group or thread

Press and hold a thread and choose **Add to Space**. Choose **This thread** or the project by name, then
tap a Space. You can also press and hold a group or project folder heading and choose **Add to Space**.

A check means you added that item directly. Tap a checked Space to remove it. A thread can still appear
there through its project or group. You can change membership in permanent [Spaces](spaces.md) you create
on your Mac. Unspaced and Automations fill themselves.

Changes need a connection and the [write token](#get-your-spaces-onto-the-phone). Wait for confirmation.
If the service is offline, the phone keeps showing its last copy and saves no changes for later.
If a Mac has unsent Space changes, it asks which copy to keep, and choosing **Use mine** on that Mac drops the phone’s change.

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

A new panel waits while you type or an approval needs your attention. Questions from other threads start folded. With several questions you see one at a time: a pick goes on to the next one, and the arrows go back and forth. Tap
**In your own words** to write an answer. **Send** sends all your answers, in one message to each thread that asked. The **✕** dismisses a question without telling the agent.

To set it up, open **More › Settings › Needs you**, tap **Switchboard address and token**, and enter the address and a reader token
made for this phone. If the phone offers to save a password, choose **Not Now**.

**Save** checks the connection. **Connected** tells you how many questions are open. If the phone can’t reach
Switchboard, check Tailscale. **Save anyway** keeps the address and token for when you’re back online.

In a chat, only the newest **Needs you** lines show. Tap the hand under an older reply to see what it needed.

## Sort the list, or hide its groups

In **Filters**, under **Order**, choose **Agent's last message**, **Your last message**, **Name** or **Your own order**, which is
how you arranged it. Threads you pinned stay on top, under **Pinned**. The rest of their groups stays in the list below. Turn off **Show groups** for one plain list. The threads stay in their
groups, and you can turn it back on at any time.

Groups you put inside other groups on your Mac also appear that way in **Pinned** and **Active**. Tap an outer heading to fold both levels.

## Check your captains

When you have open captains, tap **Captains** to list them from every Space, with their state, machine and last
activity. Tap one to open its conversation, where its latest report is. See [Captains](captains.md).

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
   the **Snapshot URL**. Use the **read token** to view Spaces only, or the **write token** to change membership
   across your devices. Tap **Save Space sync settings**.

Already connected? Tap **Edit** to replace your token. The phone checks the address and token before saving.
The Spaces row in Settings shows which token works.

The Mac sends permanent Spaces, their members, project paths, grouping settings, hidden items and rules,
the Automations Space setting and which groups sit inside others. Temporary Spaces and the selected Space stay on the device.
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
