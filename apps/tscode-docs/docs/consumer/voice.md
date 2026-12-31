---
title: "Voice mode"
description: "Set up voice mode, ask what needs you, answer or start threads by speaking, and see what a session costs."
---

# Voice mode

Voice mode is a spoken conversation about your threads. You can ask what is waiting, hear what a thread said,
answer it, or start a new one, without typing.

## Set it up

On iPhone, open **More › Settings › Live voice** and tap **Key endpoint and token**.

On your Mac, follow these steps.

1. Open **Settings › TS Code › Voice mode**.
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

## Talk through one thread on a Mac

Double-click either waveform or press **⌘⇧Space** twice quickly to start **Voice only**. It uses your ChatGPT
plan and the same voice token. A single click or shortcut waits 300 ms for the second tap, then
starts **Full voice** or ends the call. Press Esc to cancel a pending tap. A single click on another
thread's waveform leaves the call alone. Double-click there to switch modes on the original thread.

Voice only gets the open thread's title and the end of its messages once, up to 3,000 characters in all.
To talk about a hidden thread, use its own waveform. The sidebar and shortcut skip hidden threads.
Wait for the greeting. Voice names the thread or says it has no thread notes. Either way you can
talk and ask for advice. Voice only can't look up more, send a message or change anything.

To act, click **Switch to full voice** or double-tap again, then say what you want done. The new call gets
the last few lines for context. You have to ask again before full voice can act. If you started from the
sidebar or shortcut, full voice can check all your threads. If you started on a thread's waveform,
full voice stays on that thread. Switch back the same way. Voice only picks up the last thread you
discussed, even if you've opened another one. Each switch starts another session and keeps your
microphone muted if you muted it.

## Ask for something in full voice

In either kind of full voice session you can say things like:

- "What's the status of this one?"
- "Catch me up on today." Recaps go back up to 48 hours.
- "Answer option two for the first question, and yes for the second." If a thread asks several questions, answer
  them together.
- "Tell it to run the tests again."
- "Settle it", or "snooze it until tomorrow morning."

A session about everything can also tell you what is waiting, find a thread from a rough description, start a
thread in a project you name, run one of your allowed skills, and mark threads read or unread. When you talk about one thread, it opens in the main window, or comes forward if it has a window of its own.

What is waiting includes finished threads whose last message says what they need from you, and questions a thread left open while it works on. Voice tells you how many
approvals, decisions and other steps there are and how long they take.

It also knows "this one" or "this thread" as the thread open in the main window, or the one you are reading in Home's Inbox,
as you start to speak. On the phone it is the thread on screen. If it can't be sure which one that was, it asks.

A session about one thread can also steer it, which adds your words to the work already running. A normal message
joins that work too, unless the agent is waiting for you or can't take one yet.

## Ask Voice Hands a question or give it a task

On web or desktop, open **Settings › TS Code › Voice mode › Voice Hands**. Choose a machine and project,
check the provider and model, then click **Set up Voice Hands**. This creates a normal thread called
**Voice Hands** in the project. You can open it in the sidebar, type in it and change its provider, model or access.

**It starts with Full access.** Voice sends requests right away without asking you to confirm. If it
mishears you, the agent could change something you didn't intend. Choose **Supervised** in the thread
if you want the agent to ask for approval when needed.

Voice answers quick questions itself. For a longer question, try asking why a thread chose an approach
or how two plans compare. You can also give Voice Hands work of its own, like writing a checklist.
Work for an existing thread goes to that thread. In a call about one thread, you can refer only to that one.

If voice has just read a message, a recap or a question from a thread, or answered one for you, it can still ask Voice Hands a
question. It waits for you to speak again before sending a task.

Keep talking while Voice Hands works. Voice follows one request at a time and gives you the result when
there's a pause. If you move a waiting request into work already under way, voice tells you to look in the
thread instead. You still get the usual notifications, and hearing the answer leaves the thread unread
until you read it.

After 90 seconds voice tells you if the work is taking longer or the machine is away. After four minutes
it stops waiting. If it saw the work start or join the queue, it tells you the work is continuing.
Otherwise it tells you it couldn't confirm the request arrived. Check the Voice Hands thread before
asking again.

The thread keeps its history. Each request includes up to six recent lines of the call and the ends of
the threads you ask about. Forgetting conversations stops voice from sharing more lines from that call.
Copies already sent stay in the thread. The agent's usage is separate from the voice cost shown below.

**Disconnect Voice Hands** turns the helper off on this device. The thread and its history stay on the machine.

## Send a message, or start a thread

Once you ask, a message or an answer goes at once, and so do settling, snoozing and marking read or unread. There is no
confirm step, and a sent message can't be taken back. If something was wrong, say so, and voice sends the correction.
To reverse a settle, a snooze or a read mark, ask for the opposite.

Before it starts a thread or runs a skill, voice tells you what it will do and where, and waits for your yes. If you
change something, it asks again.

## Ask to be told when it's done

Add "let me know when it's done" when you send a message, answer a question or start a thread. You can also ask about
a thread that is already working. Voice then tells you when that work finishes, fails, is stopped, or needs you to
answer or approve something. It tells you once, so if the thread stopped to ask you something, ask again when you
answer.

This works only while the session is open. A session ends after 2 minutes of silence, so for longer work, check the
thread itself.

## End a session

Click **End**, press Esc or ⌘⇧Space, or click the waveform again. A session also ends after 2 minutes of silence
unless Voice Hands is still checking. The 30-minute limit always applies. A late answer stays in the helper thread. The transcript stays in the panel, with **Copy transcript** and **Start again**, until you
close it.

## Check the time and cost

The panel shows how long the session has run. Full voice also shows its estimated cost in dollars.
Voice only uses the ChatGPT plan and shares the daily session limit with full voice. If you reach it, the panel says
**Today's voice limit is reached**.

To compare full voice sessions, open **Settings › TS Code › Voice mode** and look under **Recent sessions**. It lists your last
five, with each one's length, estimated cost, and how long voice usually took to start answering: **Reply** when it
answered directly, and **Reply after a tool** when it had to look something up or do something first. A session is
added when it ends.

**Copy all as JSON** copies up to 50 sessions with more detail, and **Clear** deletes them. Only numbers and error
codes are kept, on this device. What you said, thread names and messages are never saved there.

## Good to know

- Voice waits for a short pause before it brings up something you didn't just ask about, such as a message that
  couldn't be sent. If you keep talking, it keeps waiting. If the session ends first, you won't hear it, so check the
  panel.
- Voice can misunderstand you, and it acts on what it heard. The panel shows what it sent.
- It can't approve permission requests or see screenshots. Do those in the thread.
- Threads you hide in the sidebar, by a rule or one at a time, stay out of what's waiting, searches, counts and
  recaps, as they do on Home. So do automations, unless you show them or pin them. A hidden thread still comes up while it needs
  you, and voice can finish what you started with it. Starting voice from a hidden thread works as usual. After a Mac connects or wakes, voice may bring up an automation until that Mac's scheduled tasks load, as Home does.
- It knows T3 threads only, not sessions in other apps, and it works in English.
- It won't send a message over 2,000 characters, or one that seems to contain a password or token.

How it works: [Voice mode](../maintainer/features/voice.md)
