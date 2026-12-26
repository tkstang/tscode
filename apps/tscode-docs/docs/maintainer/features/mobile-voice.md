---
title: "Voice on the phone"
description: "How live voice runs in the iPhone app, the rules it adds to the desktop's, and what only a real phone can prove."
---

# Voice on the phone

Live voice in TS Code for iPhone, about one thread or about everything. [Voice mode](voice.md) describes what it
does and [how it works inside](voice-internals.md) describes the machinery. This page covers only what the phone
adds. It is on the phone branch, and **no real phone or real voice service has run it yet**.

## Where things are

- **Shared:** `packages/client-runtime/src/voiceMode`. `createVoiceMode` in `voiceMode.ts` wires a session together, and
  each client passes in its audio, threads and commands. Never copy the gate or the session into an app.
- **Phone:** `apps/mobile/src/features/voice-mode`, and the native module `apps/mobile/modules/t3-live-voice`.
- **Hide rules:** `packages/client-runtime/src/mobileSpaces/voiceList.ts`.

## The rules the phone adds

They are options that the web client leaves off.

- **Leaving the app cancels anything unsent and ends the session.** React Native runs due timers once more on the way
  out, before JavaScript hears that the app has left. So a send asks the native module (`presence`) and not `AppState`. It asks
  again as the request leaves, because a command first waits for the thread's earlier ones.
- **After voice reads a thread's messages or question, it can't act until a new turn begins.** Titles, projects and
  machine names don't count, because every search returns them. An answer's result leaves out the question's words, so
  they don't reach the model that way. A status that says exactly what the last one for that thread did
  doesn't count: voice often checks a question again before answering, and that used to take back his yes every time.
  On every client, a question that changed since it was read, even only in an option's value, needs a new turn.
- **The 2 seconds start when the message is on screen.** The card measures the row, its Undo and the first lines
  of the message against the screen and the keyboard. A message that can't be seen, or stops being visible, is not sent. A sheet opened later sits above
  the card, so while a message waits the card also asks the native window whether a touch would still reach that row.
  It asks once more as the 2 seconds end, and no answer within half a second counts as hidden.
- **End stops a waiting message too.** On the Mac it still goes unless he presses Undo.
- **Snooze and settle need the thread's machine.** The app would otherwise keep them and send them after voice ended.
- **A lost message is reported as unknown, never sent again.** Voice doesn't use the phone's outbox, which would
  deliver it later.
- **The key endpoint must be HTTPS,** except on the device itself.
- **A call, dictation, or connecting or removing headphones ends the session.**
- **Voice doesn't answer a question he has typed for.** Resolving it would delete his unsent text or photos, so voice
  tells him to send or clear them first. It checks again as the 2 seconds end.

## The card and its small button

- **The small button docks in a corner,** the top right until he drags it (Thomas, 2026-12-25: at the bottom it covered
  Send). The corner is kept in the phone's preferences, and the card opens on that side.
- **With the keyboard up, both sit at the top** on the same side, whatever corner was chosen, because the composer and
  its send button take the bottom. They go back when the keyboard closes. The same
  happens while More is open, whose choices rise from the tab bar.
- **The overlay needs its own gesture root.** It is a separate window, outside the app's.

## Hidden threads

The phone gets the hide rules from [Publish Spaces](mobile-spaces.md). Each session about everything reads them again as
it starts. Until that answer arrives, or without Space sync, only threads that need you come up, which no hide rule
covers on the desktop either. A cached copy doesn't count, because a thread may have been hidden since. Until then every
answer about all threads says it is partial, and the phone asks for the rules again every 20 seconds.

## Audio

- **One engine for the microphone and the reply.** Apple's echo canceller removes only what its own engine plays.
- **One clock.** Capture times, played reports and the session's `now` all come from the native host clock. The echo guard
  means nothing if they don't.
- **Guesses lean one way.** An unknown latency makes speech look earlier and the assistant sound longer. That refuses an
  act that was fine; the other way lets an echo act.
- **Live voice doesn't use the background audio mode,** though the app turns it on for video. The module closes the microphone itself when the app enters the background.
  It also starts on the main thread, where iOS announces that, so the two can't overlap.
- **Audio lost in the first second and a half is started once more.** Turning on echo cancelling, or headphones changing
  mode, can make iOS stop the engine right after it starts. The second try goes through the module's `start`, which
  refuses in the background. Headphones taken away and calls are watched apart from the engine (`taken`), so they end
  the session even then. After that, voice ends and the card says so. Never restart the engine inside the module:
  that could reopen the microphone just as the app is left.

## Try it without OpenAI

`fork/pretend-voice` plays both sides in the simulator. It proves the conversation, sends, Undo, hiding and the screens.
It can't prove hearing, echo, a real interruption, Bluetooth, cost, or how the real model behaves. For those, use the
list under [Prove it on a device](voice-internals.md#prove-it-on-a-device).
