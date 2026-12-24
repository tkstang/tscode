---
title: "Tools and services"
description: "The outside services this app can read, what each one adds, what happens without it, and where its address and token go."
---

# Tools and services

Two features in this version of T3 use a service you run yourself: Home's list of sessions from other apps, and voice mode. Both are
optional, and everything else works without them.

Both are set under **Settings › Custom T3**. The addresses and tokens stay on the device where you enter them, so set
them up again on each one. A saved token is never shown again, but you can choose **Replace** or **Remove**.

## See sessions from other apps on Home

**Switchboard** lets Home's **Inbox** list the Orca and super.engineering sessions that are waiting for you, or that
finished and you haven't looked at. Each one shows its title, app, project, machine and how long it has waited, as
far as Switchboard knows them.

You can't open or answer these sessions from Home. Select one to see where to find it, or choose
**Hide until it changes**.

**To set it up,** open **Settings › Custom T3 › Home**. Under **Switchboard**, save the **Endpoint URL** and the
**Reader token**. The URL is Switchboard's own address, with nothing after it. Home checks every 15 seconds while you
can see it.

**To choose where they appear,** use **Orca and super.engineering** on the same page, or the options button on Home:

- **Mixed in** puts them in **Needs you** and **Ready for you**, after T3's own threads. This is how it starts.
- **Own group** puts them under **Other apps**.
- **Hidden** leaves them out and stops checking.

**Without it,** [Home](home.md) lists T3 threads only. If Switchboard stops answering, Home keeps the last sessions
it read, dims them and says so above the list. Your T3 threads aren't affected.

Switchboard is a separate project. Its own documentation, in its own repository, covers installing it and getting a
reader token.

## Talk to your threads

The **voice endpoint** lets [voice mode](voice.md) start. Each time you start a session, the app asks it for a
short-lived OpenAI key, so your main OpenAI key never has to be in the app. The conversation itself then goes
directly between the app and OpenAI, and is billed to the OpenAI account behind the endpoint.

**To set it up,** open **Settings › Custom T3 › Voice mode**. Under **Key endpoint**, save the **Endpoint URL** and
the **Voice token**. The URL is the service's own address, with nothing after it. This token is separate from Home's reader token.

**Without it,** starting voice shows **Voice mode isn't set up**, with a link to its settings. If the endpoint is
down, refuses your token or has reached its daily limit, the panel says which.

Switchboard provides this endpoint too, so its documentation also covers the voice token, the OpenAI key and the
daily limit.

## If something stops working

| What you see | What to do |
| --- | --- |
| **Switchboard isn't answering.** | Check that Switchboard is running and that this device can reach it. |
| **Switchboard refused the reader token.** | Replace the token in **Settings › Custom T3 › Home**. |
| **Couldn't reach the key endpoint** | Check the address in **Settings › Custom T3 › Voice mode**, and that the service is running. |
| **The voice token was refused** | Replace the token in **Settings › Custom T3 › Voice mode**. |
| **No OpenAI key for voice** | Add an OpenAI key to the service. The app can't fix this one. |

[The phone app](phone.md) uses a different service to receive your Spaces. It is described on that page.
