---
title: "Voice mode"
description: "Set up voice mode, ask what needs you, answer or start threads by speaking, undo a message and see what a session costs."
---

# Voice mode

Voice mode is a spoken conversation about your threads. You can ask what is waiting, hear what a thread said,
answer it, or start a new one, without typing.

## Set it up

1. Open **Settings › Custom T3 › Voice mode**.
2. Under **Key endpoint**, save the **Endpoint URL** and the **Voice token**. Both come from a service you run,
   described in [Tools and services](tools.md).
3. Under **Skills voice can launch**, add or remove skills. It starts with `debrief` and `next-steps`.

These settings stay on this device. Voice uses the same microphone as dictation. Your Mac asks for microphone
access the first time.

## Start talking

- **About everything:** press ⌘⇧Space, or click the waveform button near Home at the bottom of the sidebar.
- **About one thread:** click the waveform beside the microphone in that thread's message box
  (**Talk about this thread**). The panel then says **About** and the thread's title.

Wait for **Listening**, then speak. Only one session runs at a time.

## Ask for something

In either kind of session you can say things like:

- "What's the status of this one?"
- "Catch me up on today." Recaps go back up to 48 hours.
- "Answer option two for the first question, and yes for the second." If a thread asks several questions, answer
  them together.
- "Tell it to run the tests again."
- "Settle it", or "snooze it until tomorrow morning."

A session about everything can also tell you what is waiting, find a thread from a rough description, start a
thread in a project you name, run one of your allowed skills, and mark threads read or unread. When you talk about one thread, it opens in the main window, or comes forward if it has a window of its own.

A session about one thread can also steer it, which adds your words to the work already running. A normal message
waits for that work to finish.

## Send a message, or take it back

There is no confirm step. Once you ask, a message, an answer, a new thread or words added to running work wait 2 seconds, then go. The panel
counts down and shows what it will send.

To stop it, click **Undo** in the panel or say "undo that". After the 2 seconds it can't be taken back. Settling,
snoozing and marking read or unread happen at once, and you can undo the last one afterwards.

## Ask to be told when it's done

Add "let me know when it's done" when you send a message, answer a question or start a thread. You can also ask about
a thread that is already working. Voice then tells you when that work finishes, fails, is stopped, or needs you to
answer or approve something. It tells you once, so if the thread stopped to ask you something, ask again when you
answer.

This works only while the session is open. A session ends after 2 minutes of silence, so for longer work, check the
thread itself.

## End a session

Click **End**, press Esc or ⌘⇧Space, or click the waveform again. A session also ends after 2 minutes of silence,
or 30 minutes in all. The transcript stays in the panel, with **Copy transcript** and **Start again**, until you
close it.

Ending doesn't cancel a message that is still counting down. Use **Undo** for that.

## Check the time and cost

The panel shows how long the session has run and an estimate of its cost in dollars, and keeps both after you end
it. The service that issues voice keys can also set a daily limit. If you reach it, the panel says
**Today's voice limit is reached**.

To compare sessions, open **Settings › Custom T3 › Voice mode** and look under **Recent sessions**. It lists your last
five, with each one's length, estimated cost, and how long voice usually took to start answering: **Reply** when it
answered directly, and **Reply after a tool** when it had to look something up or do something first. A session is
added when it ends.

**Copy all as JSON** copies up to 50 sessions with more detail, and **Clear** deletes them. Only numbers and error
codes are kept, on this device. What you said, thread names and messages are never saved there.

## Good to know

- Voice waits for a short pause before it brings up something you didn't just ask about, such as a message that
  couldn't be sent. If you keep talking, it keeps waiting. If the session ends first, you won't hear it, so check the
  panel.
- Voice can misunderstand you, and it acts on what it heard. Watch the panel while it counts down.
- "Undo" said while voice is talking may be ignored, in case it is an echo. The **Undo** button always works
  during the countdown.
- It can't approve permission requests or see screenshots. Do those in the thread.
- Threads you hide in the sidebar, by a rule or one at a time, stay out of what's waiting, searches, counts and
  recaps, as they do on Home. So do automations, unless you show them or pin them. A hidden thread still comes up while it needs
  you, and voice can finish what you started with it. Starting voice from a hidden thread works as usual. Just after T3 connects to a Mac, voice may say that Mac's threads are left out until it knows which are automations.
- It knows T3 threads only, not sessions in other apps, and it works in English.
- It won't send a message over 2,000 characters, or one that seems to contain a password or token.

How it works: [Voice mode](../maintainer/features/voice.md)
