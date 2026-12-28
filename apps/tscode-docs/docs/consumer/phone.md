---
title: "The phone app"
description: "What the personal iPhone app adds to T3's own: Spaces, Needs you, Blocked threads and Captains, and what it needs to work."
---

# The phone app

TS Code is a personal version of T3's phone app. It adds the parts of this desktop app that help you see which
threads need you.

It is a test build for iPhone and is still being set up. It isn't publicly available: there is no App Store page or
download. This page describes what the test build contains, and that may change.

## See what needs you first

Threads with a question or an approval are listed under **Needs you**, above your pinned threads. The ones in the
Space you are viewing come first, then **Other Spaces**. If you group the list by project folder, it keeps the
folders and has no **Needs you** section.

A thread is also listed there, marked **Blocked**, when its finished reply asks you for something. If that is wrong,
press and hold the thread and choose **Not blocked on me**. To bring the mark back, choose **Restore Blocked**. See
[Needs you](needs-you.md) for how this works on the desktop.

## Switch between Spaces

Tap the Space name at the top of the list, which starts as **All Spaces**, and pick one. The numbers count
questions and approvals. Your choice on the phone doesn't change the one on your Mac.

You create and edit [Spaces](spaces.md) on your Mac, not on the phone.

## Choose what the list shows

Tap **Filters** to change:

- **Requests from other Spaces**, which is on at first.
- **Blocked**: **Off**, **This Space and captains** (the first setting) or **All Spaces**. In All Spaces, the first
  setting checks captains only.
- **Hidden projects**, **Hidden threads** and **Automations**, which are off at first.

**Reset filters** puts them all back.

## Check your captains

When you have open captains, tap **Captains** to list them from every Space, with their state, machine and last
activity. Tap one to open its conversation, where its latest report is. See [Captains](captains.md).

## Get your Spaces onto the phone

Use a desktop build that includes **Publish Spaces**. Publishing is off until you turn it on.
Choose just one Mac to send your Spaces to a private service you run. The phone reads a copy from there.
To change them on more than one Mac, use [Edit Spaces on this Mac](spaces.md#change-your-spaces-on-every-mac) instead.

1. On one Mac, open **Settings › Custom T3 › Spaces**, find **Publish Spaces**, enter the service's full
   `https://` address, ending in `/spaces`, and the write token, and choose **Start publishing**.
2. On the phone, tap the Space name, then **Space sync**. Enter the same address as
   the **Snapshot URL**, and the **Phone read token**, which is a different token. Then tap **Save Space sync settings**.

The Mac sends permanent Spaces, their members, project paths, grouping settings, hidden items and rules,
the Automations Space setting and which groups sit inside others. Temporary Spaces and the selected Space stay on the device.
Only use a service you trust. The desktop profile saves the write token.

Choose **Publish now** to resend the current copy. **Stop and forget token** stops future updates and leaves
the last copy on the service. **Disconnect** in Space sync removes the phone's connection.

If the service can't be reached, the phone keeps using the last Spaces it received. Without Space sync, you still
have **All Spaces**, **Needs you** and **Captains**.

## What it needs

- An iPhone with the test build installed.
- T3 running on each machine you want to reach, paired directly with the phone. In **Add environment**, paste the whole
  pairing link into the address field, and the code fills itself in.
- The Space sync service, if you want your Spaces.

## What it leaves out

Keep T3's official phone app for push notifications. The test build also has no hosted sign-in, widgets, sharing
into the app from other apps, or automatic updates. [Voice mode](voice.md) is on the desktop only.
