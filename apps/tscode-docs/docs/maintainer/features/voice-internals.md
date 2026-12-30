---
title: "Voice mode: how it works inside"
description: "Voice's session, audio, tools, timings, cost and data use, where to improve it, and what a port to another client must keep."
---

# Voice mode: how it works inside

For anyone changing, tuning or porting voice. [voice.md](voice.md) is the page to read first: what voice does,
the decision behind each choice, and the limits Thomas accepted. This page explains the machinery: what talks to
what, the order things happen in, every timing and limit, and what a port to another client has to keep.

Checked against `tkstang/custom-6683` at 43818c19d0 (2026-12-24), then updated for measurements, held notices and
"tell me when it's done", added the same day, and for acts that go at once (2026-12-26). A change to voice that makes something here
wrong updates this page in the same commit. The shared files are in `packages/tscode-shared/src/voiceMode/`, and the web
client's own (`voiceMode*.ts`, the worklets, the panel) in `apps/web/src/components/voiceMode/`.

## Voice only

On the Mac, `voiceModeController.ts` supplies a second call adapter, `voiceOnly.ts`. All other clients
keep the ordinary single tap. Both calls use the same microphone choice, panel, session limits and
`VoiceTalks` store. The adapter gets a note and caption and state callbacks. It has no tool host, sender,
feedback outbox or thread controls.

- The page opens a WebRTC peer with the microphone and an ordered `oai-events` data channel. It posts
  only `{v: 1, sdp: offer}` to `<endpoint>/voice/live-call` with the saved bearer token. Switchboard
  sets up a ChatGPT-plan call and returns `{v: 1, sdp: answer}`. The page plays the remote audio track.
  The route is experimental. A 404 means it isn't installed and a 502 means setup failed. Only a 503
  with `code: busy` gets one retry, after two seconds with the same offer, unless the call ended.
- On `session.started`, the page sends up to 3,000 characters in 500-character `session.context.append`
  pieces. Only the masked title, latest user and assistant prose and any switch note go in. The thread
  comes from the composer or the thread open at the double tap. Home only runs its filters during a call.
  Start connecting, then wait up to five seconds for the first filtered list before looking up that key in
  `items()`. On timeout, leave the thread out. Using `reachable()` here would leak hidden threads.
  Set the channel to `commentary` on every piece. Omitting it can make voice read thread text aloud.
  After 300 ms, send one `speakable` request for a short greeting naming the thread or saying there
  are no thread notes. Its audio and caption arrive like any other reply.
- Every `delegation.created` gets the same `delegation.context.append` with the item's ID. It asks the
  model to give advice with a reason, acknowledge missing facts or explain how to switch for an action.
- Each speaker can start before the other's `turn.done`. Keep one unfinished line per speaker from
  `input_transcript.added` and `output_transcript.added`, replace it with the final transcript, and
  keep unfinished lines on exit. Captions are masked and clipped before display
  and Copy. Each update resets the quiet timer. A disconnected peer gets eight seconds to recover.
  A failed or closed peer ends the call immediately. Ending sends `session.close` if
  possible and releases the microphone, peer and playback even on failure.
- Switching closes the old call first. `unforgotten()` checks whether another window forgot it.
  Ending or starting a call during that check cancels the switch. Keep the latest 1,000 masked characters
  across switches, including silent calls. Forgetting clears those lines and cancels a switch still connecting.
  Retry reuses the handover only if the switch never connected. After a drop, it includes the latest
  words, topic and mute state. A fresh start clears the lines and topic. Full voice keeps its original scope.
  A thread named in the background doesn't limit the tools it offers. Full voice appends a system note
  before its tool-free greeting, with no user turn to authorize an act. Only a new spoken turn can do that.

## The shape of full voice

Voice is a client feature. The page holds the conversation with OpenAI itself, runs the tools itself, and acts on
threads with the same commands T3's own buttons use. No T3 server knows voice exists.

```mermaid
flowchart LR
  accTitle: The parts of a voice session
  accDescr: How the page, its audio worklets, OpenAI, the key endpoint and T3 connect during a voice session.
  Mic[Microphone] --> Audio[voiceModeAudio]
  Audio -->|PCM frames with capture times| Session[VoiceSession]
  Session <-->|one WebSocket| OpenAI[OpenAI Realtime]
  Session -->|reply audio| Audio
  Audio -->|what has played| Session
  Endpoint[Key endpoint] -->|60 s key| Session
  Session -->|tool calls| Tools[Tool host]
  Tools -->|reads| Reads[T3 state and queries]
  Tools -->|take_action| Gate[ActGate]
  Gate --> Acts[VoiceActs]
  Acts --> Sender[sender]
  Sender -->|T3 commands| Server[The thread's T3 server]
  Server --> Agent[The thread's agent]
```

Four things follow from that shape:

- **The voice model does no coding.** It reads short excerpts, talks, and asks for acts. Work is done by the
  thread's own agent, which sees an ordinary message, answer or new thread.
- **Voice doesn't hear back by itself.** `take_action` returns as a message leaves, not when T3 has confirmed it or the
  agent has answered. Voice is told later only when a message was refused, its outcome is unknown or an answer cannot be watched,
  when a skill it launched stops, or when work
  Thomas asked to hear about is done ([Watching for the end](#watching-for-the-end)). For anything else Thomas has to ask.
- **There is no MCP and no server tool** in the path. An agent can't drive voice, and voice can't call an agent's
  tools.
- **Everything ends with the page.** Closing or reloading it drops the session and its captions.

## A session from start to end

`createVoiceMode` in `voiceMode.ts` owns the client's single `VoiceSession`, its audio, and the state the panel shows.
`session.logic.ts` is the state machine. It knows nothing about browsers: the socket, the key, the microphone, the
clock and the tools are passed in.

### Starting

The steps run one after another:

1. **Microphone.** T3's chosen microphone opens with echo cancellation, noise suppression and auto gain requested,
   and both audio worklets load. It comes first so that a refused microphone doesn't use up a key. This step has
   no time limit: an unanswered permission prompt stays on "Connecting…".
2. **Key.** `POST <endpoint>/voice/session-key` with the voice token. It gives up after 15 s.
3. **Socket.** `wss://api.openai.com/v1/realtime?model=<model>` with the subprotocols `realtime` and
   `openai-insecure-api-key.<key>`, which is OpenAI's method for browsers. It gives up after 10 s.
4. **Configuration.** One `session.update` carries the instructions, the tools and the audio settings. The session
   is live when `session.updated` arrives, and fails if that takes more than 15 s.

A session keeps the instructions and tools it started with. A new build reaches voice only through a new session.

### Session settings

| Setting         | Value                                                    |
| --------------- | -------------------------------------------------------- |
| Model           | `gpt-realtime-2.1`, chosen by the key endpoint           |
| Voice           | `marin`, chosen by the key endpoint                      |
| Audio           | PCM16, little-endian, mono, 24 kHz, both ways            |
| Output          | Audio only; its transcript comes with it                 |
| Transcription   | `gpt-transcribe`, English                                |
| Noise reduction | `far_field`, OpenAI's own, before turn detection         |
| Turn detection  | Server VAD: threshold 0.7, 300 ms prefix, 500 ms silence |
| On a turn's end | Nothing by itself; the page asks for the reply           |
| On speech       | Nothing by itself; the page cancels and trims            |
| Tools           | `tool_choice: auto`                                      |
| Tracing         | Off                                                      |

No limit on reply length, reasoning setting or context truncation is sent, so OpenAI's defaults apply.

### States

| State         | Means                                                                        |
| ------------- | ---------------------------------------------------------------------------- |
| `connecting`  | Any of the four steps above                                                  |
| `listening`   | Live, with nothing under way                                                 |
| `thinking`    | A turn just ended, a response is being built, or a tool is running           |
| `speaking`    | Reply audio has arrived that hasn't finished playing                         |
| `idle`        | No session, or one that ended, with the reason                               |
| `unavailable` | It couldn't start, or the connection dropped, with a code the panel explains |

Microphone frames go to OpenAI in `listening`, `thinking` and `speaking` alike, so talking over a reply or a tool
call is heard. Muting stops them.

### Ending

- **By Thomas:** End, Esc, the waveform or ⌘⇧Space.
- **By itself:** 2 minutes with nothing happening, or 30 minutes in all. Activity is any server event, playback
  moving on, or a tool result. A running tool, a note waiting for quiet, an unfinished response or audio
  still playing holds the end off.
  Speech counts when it starts and stops, so one unbroken stretch of over 2 minutes could end the session.
- **A launched skill doesn't hold the session open.** If Thomas stays quiet while it runs for more than 2
  minutes, the session ends and the result is never read out.
- **By failure:** a dropped socket ends the session. **There is no reconnect and no resume.** Starting again
  begins a new conversation that remembers nothing.

Ending closes the socket and the microphone, and drops queued audio and every handle. Acts belong to the page, not
the session, so one already on its way still goes.

## Audio

### Microphone to OpenAI

1. `captureWorklet.ts` runs on the audio thread. It takes the first channel, resamples it to 24 kHz with T3's
   `PcmResampler`, and cuts it into 40 ms PCM16 frames (1,920 bytes).
2. Each frame is stamped with the **audio clock** at the end of the block that completed it.
3. The page turns that into a capture time: now, less how long the frame waited to be handled, less the
   microphone's latency. The latency is the track's own figure plus 20 ms, or 150 ms when it reports none, and
   never more than 1 s. The time given to `VoiceSession.audio` is for the frame's **last** sample; the session
   subtracts the frame's length itself.
4. The session records where the frame sits on its input timeline, and sends it as base64 in an
   `input_audio_buffer.append`.

The capture time matters because OpenAI reports the start of speech as an offset into the audio it received
(`audio_start_ms`), not as a time. The recorded positions turn the offset back into a clock time. Using the time
the
event arrived instead would date speech late, and make an echo look like a fresh turn.

### OpenAI to the speakers

1. Each `response.output_audio.delta` is decoded, split into pieces of at most 16 KB, and queued under its audio
   item's ID (`a1`, `a2`, …).
2. `playbackWorklet.ts` resamples it to the device's rate and plays it in order.
3. About every 100 ms, and at once when an item runs out, it reports **how many milliseconds of each item have
   played, and whether the item has drained**.
4. The page holds each report back by the output latency (`outputLatency` plus `baseLatency`, plus 30 ms, 1 s at
   most), so it takes effect when the sound is heard.

An item is finished when OpenAI has said it is complete, it has drained, and what played is within 50 ms of what
arrived. That moment is when the assistant "stopped talking".

**These reports are not a progress bar.** The `speaking` state and the idle timer depend on them, and so do two
behaviors that matter more. A client that never reports an item as drained would stay in `speaking`, treat every
turn as over the assistant, and never act.

- **Interrupting.** The page cancels any response still being built. If audio is playing it also empties the queue
  and sends `conversation.item.truncate` with what had played, so the model's memory matches what Thomas heard to
  within a report or so. A tool the cancelled response had called still finishes and returns its result. It gets no
  follow-up and cannot switch threads or change the coverage notice over a newer turn.
- **The echo guard.** Whether a turn began while the assistant was audible decides whether it may cause an act.

### Clocks

`voiceClock.ts` is monotonic, so a change to the system time can't move a turn. Every estimate leans the same way:
microphone latency makes speech look earlier, and output latency makes the assistant look audible for longer. A
wrong
guess refuses an act that was fine. It should not allow one that wasn't, except on a device or route slower than
the estimates.

The capture times and the session's own `now` must come from the same clock. If they don't, the echo guard
compares unrelated numbers.

## Turns, responses and which one an act belongs to

This is the hardest part of voice, and where every serious review finding has been. An act is allowed only for the
turn that the calling response answers.

### Which turns get an answer

OpenAI only reports when sound starts and stops. A turn is **held** until its transcript says what it was, and nothing
is asked of the model while one is. `#decide` in `session.logic.ts` then settles it once; `wordsOverVoice` in
`echo.logic.ts` reads the words of a turn that began while voice was audible.

| Turn                            | Began in quiet                       | Began over voice                                   |
| ------------------------------- | ------------------------------------ | -------------------------------------------------- |
| No words                        | Dropped                              | Dropped                                            |
| Only "um", "hmm" and such       | No answer; stays in the conversation | The same                                           |
| Voice's own words               | Answered                             | Dropped, unless they are only "yes", "no" and such |
| A stop word, or four words      | Answered                             | Cuts voice, then answered                          |
| A short answer, or a number     | Answered                             | Answered once voice has finished (1)               |
| Other short words               | Answered                             | The same, but dropped where voice hears itself     |
| Transcript failed or over 1.5 s | Answered                             | Dropped if the sound was short, else answered      |

(1) Where voice hears itself, only if it asked something; otherwise dropped.

- **Where voice hears itself** is a client whose `cutOnSound` says no: the phone, on its speaker. Its echo there is mostly
  words voice never said, so comparing them with its own can't find them, and they include "Yes." and "Sure.". An act on
  such a bare answer over voice is refused as `maybe-echo`. So is one over something that asked nothing, on any client.
- **`semantic_vad` was tried and rejected** (real service, 2026-12-27). It keeps a sentence with a pause whole, but holds
  a quick "yes" or "stop" for 3 to 4 seconds. A pause mostly doesn't matter now: if he goes on before the answer is
  heard, it is dropped and all of it is answered.
- **Over voice** goes by when the sound itself began, not when it was reported, and includes 150 ms after voice ended.
- **Dropped** means the item is deleted from the conversation, since the model would answer it with whatever came next.
- **`wordsOverVoice` never allows an act.** It only decides whether voice replies. `soundsLikeEcho` stays the act's own,
  stricter check. If voice's own transcript was still incomplete when his words came, it counts as incomplete for good.
- **800 ms of sound cuts voice before any words.** OpenAI reports a stop only after 500 ms of silence, so the timer
  runs for both; at 800 ms alone, "perfect" would cut. Where voice hears itself, only words cut it.
- **A reply not yet heard is cancelled as soon as he makes a sound,** or it would start over his words. If the sound
  proves to be nothing, it is asked for again.
- **A dropped turn is still the latest one.** An act for the words before it is refused as `not-heard`, so voice asks
  again.

### What a turn records

`input_audio_buffer.speech_started` creates the latest turn. At that moment the session fixes:

- when the speech began, if it can be known;
- whether it began **over the assistant**: any item unfinished, a start less than 300 ms after audio ended, or an
  unknown start. After an interruption the assistant counts as audible for 500 ms more, since audio already
  queued still
  plays, which makes the guard 800 ms. The start is `audio_start_ms`, which the code takes to include the 300 ms
  prefix, so real speech within about 600 ms of the assistant's end, or 1.1 s of an interruption, is suspect.
  Most answers are that quick, so `echo.logic.ts` then compares the words: with all of what was playing if the first word came while it was audible, else only
  with the end of what played last, as only that can still echo. The assistant's words are read at the decision,
  since a transcript can arrive after its audio. While they are incomplete only a leading "yes" passes; unknown
  words or an unknown start stay refused.

The transcript is added when it arrives, normally before the model is asked to answer. `take_action` waits up to
2 s for it. A system note sent after the turn began marks the turn as noted, and
a noted turn can't cause an act.

### System notes

The page tells the model things Thomas didn't say: a message wasn't sent, a skill or
watched work stopped. A note could prompt the model to act, so once one is sent, the turn before it can no longer
cause an act.

Notes therefore **wait for quiet**: 1.5 s in `listening` with nobody talking, no response or tool under way, and
nothing playing. Any activity starts the wait again. All waiting notes go out together, with one response. Notes
still waiting when the session ends are dropped, and a message's failure is told only to the session that asked
for it. OpenAI reports speech slightly late, so a turn also counts as noted when its speech began before the last
note went out. Before 2026-12-24 a note went out at once, and one that landed mid-conversation blocked the act
Thomas had just asked for.

### Who asked for a response

The page asks for every response (`response.create`): to answer a turn, after a tool result or a system note, and once
to greet as the session starts. It has at most one request outstanding, so the next response to be created is that
one's, and its turn is known:

| Response                                     | Turn it answers                                                          |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| An answer                                    | The latest turn, even a dropped one, which can't act                     |
| After a tool result or a note                | The turn it was asked for; none when several joined with different turns |
| The greeting                                 | None, and it may not use tools                                           |
| Never seen created, or created without an ID | None                                                                     |

A response that answers no turn can still talk and read, but `take_action` refuses it.

What waits, and for what:

- **While another response is active, one is on its way, or a turn is held,** nothing is asked. Waiting requests join;
  those from different turns answer neither.
- **An answer also waits until voice has finished playing,** and replaces a waiting follow-up, because it sees the tool
  results anyway.
- **When Thomas speaks before a requested response begins,** it is cancelled as it begins, and his own is asked for after
  that.
- **When OpenAI refuses it** because a response is already active, it is retried afterwards. Each request carries
  an
  `event_id`, so the refusal is matched to the right one.
- **After a tool call,** the follow-up keeps the turn of the response that made the call, never the latest turn.
  So the earlier request can't go through once Thomas says "wait, no". The reply to "wait, no" itself could still
  act; only the model's judgment prevents that.

## Tools

`toolHost.logic.ts` defines the tools and the model's instructions. The model gets a JSON result or an error code,
never an exception.

| Tool                    | Everything | One thread | Does                                                                                                                            |
| ----------------------- | ---------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `get_attention`         | yes        | no         | What's waiting, and what threads say they need: 10 threads unless asked, 20 at most, with counts                                |
| `find_threads`          | yes        | no         | Up to 5 matches for a spoken description                                                                                        |
| `get_open_thread`       | yes        | no         | The thread open as he began to speak: its handle, title, project, machine and status. Only where the client passes `openThread` |
| `get_thread_status`     | yes        | yes        | Status, open question, how the last 3 messages begin, up to the last reply                                                      |
| `read_thread`           | yes        | yes        | A recent message in full, or a text file one names, a part at a time                                                            |
| `get_activity`          | yes        | yes        | A recap of a time window, up to 48 hours                                                                                        |
| `focus_thread`          | yes        | no         | Sets the default thread for reads and watches and puts its title on the panel                                                   |
| `ask_hands`             | if set up  | if set up  | Passes a question about the named threads to a read-only helper                                                                 |
| `watch_thread`          | yes        | yes        | Says later when the work a thread has under way stops                                                                           |
| `get_past_conversation` | yes        | yes        | An earlier conversation on this device, this thread's own first; another is only named until Thomas says yes                    |
| `stay_silent`           | yes        | yes        | Ends the response with nothing said and no follow-up, for words not meant for voice                                             |
| `submit_voice_feedback` | yes        | yes        | Files feedback about voice itself, with the transcript, outside the act gate                                                    |
| `take_action`           | yes        | yes        | The acts that session allows; [voice.md](voice.md#what-you-can-say-in-full-voice) lists them                                    |

A single-thread session's tools leave out the `thread` argument for acts, and an act on any other thread is refused
even if one is named. Its focus stays fixed.

In an everything session, `focus_thread` and `get_open_thread` set the same default for `get_thread_status`,
`read_thread`, `watch_thread` and `get_past_conversation`. Both save the current call under that thread.
Only `focus_thread` changes the panel label and the thread named in feedback. Changing focus cancels any
offer to read a conversation about another thread. Acts on threads always name their target.

At the start, `get_past_conversation` can read the latest call on any topic. A failed open-thread lookup
clears the default but leaves the saved call's thread alone. Until either tool finds a thread, voice must
ask before reading any earlier call.

### Where reads come from

- **The list of threads** is the page's live sidebar data, already loaded. `get_attention` makes no request.
- **Stated needs** come from replies the client has read already. Its `replies` gives the threads marked by `markReplyAsk`,
  apart from the unmarked ones every other read uses, and those not read yet. `voiceStatedNeeds` keeps the marks with
  `replyNeeds`, unless he has written since the run ended. A question left open (`markOpenQuestions`,
  [needs-you-panel.md](needs-you-panel.md)) counts until it is closed, whatever its thread does. Only `get_attention` asks for them, and gives them to the model as
  `statedNeeds`, the most urgent first, for threads in `items()`. Unread replies on a connected machine, a hidden thread's too, make the coverage partial.
  The web client keeps checking for open questions while voice runs, even with every window hidden. If the last
  list goes stale, `get_attention` warns that open questions may be missing.
- **Hidden threads** are left out by the same hook Home uses, `useHomeThreadFilter`. `VoiceModeThreadFilter` runs it
  while voice does and hands over the threads Home lists. A thread the rules haven't judged yet is left out, unless it waits on Thomas. Searches and recaps check the list again after their reads, so hiding a thread takes effect at once.
- **`items()` and `reachable()`** are the two lists in `VoiceReads`. Anything that brings threads up uses `items()`.
  `reachable()` includes hidden ones, and is only for a handle the session already gave out, its own thread, a watch, a launched skill, and telling one thread's name from another's. A thread the session launched counts as listed, whatever hides it. A new tool that lists threads must use `items()`.
- **`get_open_thread`** answers from a note, never from the screen as it is when the tool runs. As a turn begins, the session
  keeps what the client's `openThread` says: on the web, the main window's route or the Inbox's selected row
  (`voiceModeOpenThread.ts`). The call gets the note of the turn its response answers, or of the last one before with words. A
  turn that began before voice had said anything to the one before it `joins` it, since one answer covers both; if their notes
  differ, the model gets `open-thread-changed` and has to ask. Voice's words or its silence end that. With no turn, or one reported
  over a second after it began (`SCREEN_NOTE_MS`), when he may have opened another thread, it gets `open-thread-unknown`. The thread has to be in `items()` at that moment; otherwise it gets `open-thread-unavailable` and
  no title. Without `openThread`, neither the tool nor its instruction exists.
- **`find_threads`** scores words shared with the title, project and machine. If the description has a word of
  three
  letters or more, it also runs T3's message search on every connected environment. A message match counts for less
  than any title word.
- **`get_thread_status`** makes one `getThreadProjection` request. It returns a bounded snapshot of the thread,
  which the page cuts down. An excerpt that was clipped says `cut`, here and in a recap.
- **The last reply** (`lastReply`) is the newest message, unless that holds only `Needs you:` lines as `replyNeeds.logic.ts` reads them.
  Then it is the newest message before it that says more, in the same run and with no words of Thomas's between, and the
  repeat goes along as `closing`. `read_thread` without an item starts there, a status ends there, and a finished skill's result is that reply with the repeat.
- **`read_thread`** makes the same request for a message. Handles (`m1`, `f2`) belong to the session, and `documents.logic.ts`
  finds a message's files with T3's own link rules. A file comes from `projects.readFile` in the thread's folder, on
  whichever machine that is; a pasted or attached one is downloaded by a signed URL. Both stop at 1 MB. The text is masked whole and then
  cut, so a secret can't show across an edge. The page keeps the parts, so going on never skips or repeats
  text that changed meanwhile. Asking for part 1 reads it again.
- **`get_activity`** makes one such request per thread active in the window: the 40 most recent, 4 at a time on
  each
  machine, with 5 s for each. What it couldn't cover is returned as a sentence the model is told to say.

### What the model may see

`fields.logic.ts` is the list of text that may leave the page. It is masked for credentials, then cut:

| Field                            | Limit in characters                            |
| -------------------------------- | ---------------------------------------------- |
| Title, project, machine          | 200 each                                       |
| Question                         | 1,000                                          |
| Option label, description        | 200, 400                                       |
| Status messages                  | Last 3, 400 each                               |
| A stated need's words            | 200, 5 needs per thread                        |
| Repeated needs (`closing`)       | 1,000                                          |
| A whole message or file          | 4,000 a part                                   |
| File name, older message's start | 200, 80                                        |
| Recap messages                   | Last 2 per thread, 300 each, 6,000 in all      |
| A launched skill's result        | 2,000                                          |
| A saved call (`talks.logic.ts`)  | 1,000 a line, 8,000 in all, newest lines first |

A part is about 1,000 tokens: $0.004 to read, then $0.0004 in each later reply once cached. It takes over four minutes to
say, so a longer one would mostly be paid for unheard.

A stated need also gives its kinds, its time and "no rush", from fixed lists.

Tool output, commands, diffs, images and approval contents are never sent. Threads are named `t1`, `t2` and so
on for the session, so voice never adds T3's IDs or links. Any written in a title or message do pass through. The
microphone audio and Thomas's transcript do go to OpenAI.

Masking recognizes labelled secrets, private key blocks and a few known token shapes, including OpenAI session keys and
the Switchboard server's tokens. It doesn't recognize every bare token. For the short fields the real protection is the
list. For `read_thread` it is which files may be opened: a bare token in a message or an ordinary file does reach OpenAI.

### Errors and hints

`take_action` returns a code such as `no-pending-request`, plus a `hint` when the model can fix the call itself.
The
model is told to follow a hint that needs nothing new from Thomas, and never to say a code aloud or invent a
reason.
Add a hint in `ERROR_HINTS` when a live test shows the model stuck on a code; it goes with that code from a
proposal or the gate. The turn checks (`not-asked`, `not-heard`, `spoke-again`, `maybe-echo`, `read-since-asked`)
have their own, in `TURN_HINTS` and `READ_SINCE_HINT`. Feedback has its own checks and hints (`FEEDBACK_HINTS`): `already-filed`,
`noted-since-asked`, `read-since-asked`, and `not-asked` when no words of his match the call. It is judged by the turn its
response answers, or the last one before that with words, not by the latest. For that, `turns()` keeps every turn, and a note
or thread text marks them all. Codes in neither, such as `too-many-acts`, carry none.

## An act, step by step

For "tell the release thread to go ahead":

1. The model calls `take_action` with `reply`, a handle and the text.
2. **Build** (`proposals.logic.ts`). The arguments are checked, the handle is resolved, and the text is refused
   if it
   is over 2,000 characters or looks like a credential. The result is the exact request plus a one-line summary.
   A launch or skill run stops here the first time: the tool host keeps the request and returns the summary to ask
   Thomas about. A later `start` with that offer takes the kept request to step 3, and has to answer a later turn than
   the offer.
3. **Check the turn** (`toolHost.logic.ts`). The calling response must answer Thomas's latest turn, and the turn
   must
   have a transcript.
4. **Gate** (`gate.logic.ts`). The turn began with the assistant quiet, no note has followed it, no other act is
   being
   submitted, and fewer than 3 acts for it have passed the gate, counting ones refused afterwards. For an answer,
   the question is read again.
5. **Check once more,** immediately before handing over: still live, still the latest turn, still no note.
6. **Hand over** (`acts.logic.ts`). The page's permission on that environment is checked, and that the same message
   didn't go in the last 10 s. An answer, reply, steer or launch then goes without waiting for T3's word, which can
   take a minute on a bad connection and would keep voice silent and refuse other acts. The rest wait for it.
7. The model is told `done`, with "reply, sending now", and says what it did. If it then fails, a system note says so.
8. **Send** (`sender.ts`), with T3's own command:

| Act                                | Command                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Answer                             | `respondToUserInput`, after reading the question a third time                                                                                                                                    |
| Reply                              | `startComposerTurn`, `auto`: joins a running turn; queued while the agent is stopped until Thomas acts, which the thread is read for when the shell shows only a question asked without stopping |
| Steer                              | `startComposerTurn`, joining the running turn                                                                                                                                                    |
| Launch, run a skill                | `startTurn` with `createThread`; a skill is a prompt starting `/name`                                                                                                                            |
| Settle, unsettle, snooze, unsnooze | The command of the same name                                                                                                                                                                     |
| Mark read, mark unread             | `visit`, `markUnread`                                                                                                                                                                            |

9. **Outcome.** Sent, refused, or unknown. Unknown covers a lost connection, a message T3 never confirmed, and
   any exception after the request may have left. It also covers a settle or snooze saved locally.
   Voice never repeats it. The device can still replay it if the thread hasn’t changed. One case is recognized by T3's
   error text, "did not confirm the message". If that wording changes or is translated, voice would wrongly say
   nothing was sent.

Whether Thomas's words asked for the act is the model's judgment. Nothing after step 1 checks it.

### Watching for the end

Thomas can ask to be told when something is done. The model sets `tell_when_done` on the act that starts it, or
calls `watch_thread` for work already under way. `doneWatch.logic.ts` then waits for one run:

- **A message or launch:** the run made for it, found by message ID, even while it is queued behind another.
- **A steered message:** the run its turn item names, since it joins one already under way. It can wait first as
  a queued run that T3 cancels when the message moves, so where the message is now always wins.
- **An answer:** a live question follows the run that asked it, read just before sending. For an
  asynchronous question, follow the server's `async-answer:<requestId>` message. It can start a new
  run or join one already in progress. If neither a message nor a run can be identified at send time,
  voice reports that the answer was sent but cannot be watched. Other asynchronous questions leave
  the watch active because they do not stop the run.
- **`watch_thread`:** the last run the thread still has to do, so queued ones count.

The thread is read once at the start, then only when its row has changed and it isn't working, so a long run
costs nothing. The run is also remembered by its place in the thread, because a restart can give it another
message. Each stop is told once, however many watches share the run. There is no fallback to "the latest run": a
watch that can't find its run stays silent rather than report the wrong one. The note says the work finished,
failed, was stopped, or needs Thomas. It carries the thread's title and no other thread text. Watches belong to
the session and end with it: **after 2 quiet minutes there is nobody left to tell,** which the model is told to
say.

### Voice Hands

Only the web and desktop host supplies a helper. The device keeps machine, project, provider and thread
IDs. The title is for display. Before each send, `voiceHands.ts` fetches the provider settings and thread
again and requires the saved association, the project root, the exact Claude launch arguments and support
for `freshContext`. Setup only ever creates entries, and hides the thread with the existing setting.

The helper runs the command of a Claude entry Thomas already uses, a custom one such as his proxy first,
without that entry's own launch arguments. An unknown command could ignore the lock, so it holds only while
another enabled Claude entry on that machine has the same command. Each command gets its own helper entry
under a name never used before: changing a shared one, or reusing a removed one's name, would send another
device's questions through a sign-in nobody chose there. Entries with a configuration folder or environment
variables are not offered: their values may be secret and are hidden from the client.

T3 preapproves its own MCP tools. The Claude entry therefore denies MCP and acting tools in the launch
settings, disables hooks, skills and permission bypass, and limits tools to Read, Glob and Grep. T3 also
adds the shared attachments folder to the working directories, so the lock explicitly denies reads there.
It also denies reads of `.env*` files inside the project. Check that Read, Grep and an `@.env` mention
cannot return their contents.
When changing Claude or its adapter, check both a new and a resumed SDK session with T3's MCP preapproval
and a recording fake server. A normal entry must be able to send and write, and the locked one must do
neither. Check that project files remain readable and outside files do not.

The tool checks the requesting turn when it accepts the question, so the user can keep talking while
voice gathers the text. It accepts one question per spoken turn without confirmation. A read can precede
the question because the helper cannot act. The echo and note guards still apply. In a single-thread
call only that thread's handle is valid.

Every question requests fresh context so another call or window cannot supply its history. Just before
sending, `hands.logic.ts` gets the last six lines through `talks.unforgotten()`. It masks and quotes them,
the question and each thread's tail within 12,000 characters including instructions. Queueing gives each
message its own run. Match its user message ID, then take the last assistant message with that run ID.

A disconnect after dispatch pauses reads until the machine returns. At 90 seconds voice reports a slow
answer or an absent machine. At four minutes it releases the slot and ignores later results. Both a
pending question and a note waiting for quiet count as busy for the idle timer.
The answer uses the skill answer bound and arrives as quoted thread text in a note naming the question.
The usual note rule blocks acts until new speech. Ending the session drops the listener and invalidates
outstanding reads, leaving an answer in the helper thread.

## The key endpoint

The endpoint is a route on Thomas's Switchboard server, outside this repository. A client needs only this contract:

- **Request:** `POST`, `Authorization: Bearer <voice token>`, no query string. No body is read.
- **Success:** `200` with `key` (starts `ek_`), `expiresAt`, `model` and `voice`.
- **The key** can start a session for 60 seconds. A session already open is not cut off by that.
- **The client chooses nothing.** Model, voice and expiry are set on the server. Trying another model means
  changing
  the server.
- **Limits:** 100 sessions a day shared by both modes across devices. Each request is counted before OpenAI
  is asked, and given back only if OpenAI was never asked or refused outright. A lost answer, or a key that
  starts no session, still uses one up.
- **Checks:** the `Host` must be one it knows. `Origin` is ignored, and any origin may read the answer, so the
  token is
  the only protection.

| Answer                                       | Shown in the panel as                                              |
| -------------------------------------------- | ------------------------------------------------------------------ |
| 401 `unauthenticated`                        | The voice token was refused                                        |
| 429 `daily-limit`                            | Today's voice limit is reached                                     |
| 503 `voice-key-missing`                      | No OpenAI key for voice                                            |
| 502 `openai-unavailable`, or any other error | OpenAI didn't issue a key                                          |
| Any other 4xx                                | The key endpoint refused the request. Usually the address is wrong |
| No answer, or not a key                      | Couldn't reach the key endpoint                                    |

Each device should have its own voice token, so one can be revoked alone. Tokens are entered in Settings or a
private
prompt, never in a chat, a log or this repository.

## Every timing and limit

| What                                                          | Value                                 | Where                                                                   |
| ------------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------- |
| Silence that ends a turn                                      | 500 ms                                | `SERVER_VAD`, `realtime.logic.ts`                                       |
| Audio kept from before speech                                 | 300 ms                                | same                                                                    |
| Speech threshold                                              | 0.7                                   | same                                                                    |
| Sound over voice that cuts it                                 | 800 ms, plus the silence above        | `CUT_SOUND_MS`, `session.logic.ts`                                      |
| Words over voice that cut it                                  | 4                                     | `LONG_UTTERANCE_WORDS`, `echo.logic.ts`                                 |
| Voice's tail, still over it                                   | 150 ms                                | `VOICE_TAIL_MS`, same                                                   |
| Transcript overdue                                            | 1.5 s after the turn ends             | `TRANSCRIPT_WAIT_MS`, `session.logic.ts`                                |
| Refused request made again                                    | 1 s, or when a response ends          | `REFUSED_RETRY_MS`, same                                                |
| Microphone frame                                              | 40 ms; over 16 KB is silently dropped | `FRAME_MS`, `pcm.logic.ts`; `MAX_AUDIO_FRAME_BYTES`, `session.logic.ts` |
| Played report                                                 | about 100 ms                          | `REPORT_EVERY_MS`, `playbackWorklet.ts`                                 |
| Assumed microphone latency                                    | 150 ms                                | `voiceModeAudio.ts`                                                     |
| Echo guard after the assistant                                | 300 ms                                | `session.logic.ts`                                                      |
| Extra after an interruption                                   | 500 ms                                | same                                                                    |
| An act's wait for a transcript                                | 2 s                                   | `latestUserTurn`, same                                                  |
| Quiet before system notes are sent                            | 1.5 s                                 | `NOTE_QUIET_MS`, same                                                   |
| Latest report of speech that still says which thread was open | 1 s after it began                    | `SCREEN_NOTE_MS`, same                                                  |
| Idle end, session limit                                       | 2 min, 30 min                         | same                                                                    |
| Key request, socket, configuration                            | 15 s, 10 s, 15 s                      | `keyEndpoint.logic.ts`, `realtimeSocket.ts`, `session.logic.ts`         |
| The same message again is a repeat                            | 10 s                                  | `SAME_AGAIN_MS`, `acts.logic.ts`                                        |
| Acts per turn                                                 | 3                                     | `ACTS_PER_TURN`, `gate.logic.ts`                                        |
| Message, prompt or answer text                                | 2,000 characters                      | `VOICE_TEXT_MAX`, `intents.logic.ts`                                    |
| Acts shown                                                    | last 3; the repeat check keeps more   | `KEPT`, `acts.logic.ts`                                                 |
| Captions shown                                                | 40                                    | `voiceMode.ts`                                                          |
| Captions copied or kept                                       | 200                                   | `KEPT_LINES`, `talks.logic.ts`                                          |
| Sessions measured                                             | last 50                               | `voiceModeMeasures.ts`                                                  |

The prefix, the echo guard, the extra after an interruption and the acts per turn
are safety limits. Changing one needs Thomas and a review by a different model.

## Cost, delay and data use

### Measurements

Since 2026-12-24 each session records numbers about itself in this browser's storage, under
`t3code:custom:voice-mode:measures:v1`. Settings › TS Code › Voice mode › Recent sessions shows the latest
five, and copies or clears all 50.

| Recorded                      | Means                                                                                                                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `startMs`                     | Each start step: microphone (the prompt included), key, socket, configuration                                                                                                                                         |
| `replyMs`                     | From OpenAI saying the turn ended to the first reply audio arriving: `direct`, or `afterTool`. Over voice it starts once voice has finished. Add the 500 ms of silence, and the output latency, for what Thomas feels |
| `tools`                       | Per tool: how often, how long, and which error codes                                                                                                                                                                  |
| `turns`, `turnsOverAssistant` | How many turns, and how many couldn't act because of the echo guard                                                                                                                                                   |
| `turnsIgnored`                | How many turns got no answer: no words, "um", or voice's own sound                                                                                                                                                    |
| `tokens`, `responses`, `usd`  | What OpenAI reported, and its estimated cost                                                                                                                                                                          |
| `microphoneSeconds`           | Audio sent, silence included                                                                                                                                                                                          |

**Only numbers and closed codes.** `VoiceMeasureEvent` has no field for words, titles, arguments, results or IDs.
A model or tool name voice doesn't know is counted as `unknown`, and an error that isn't a plain code as `other`.
Keep it
that way: add a number, never a string from a session.

A session is written down when it ends, so closing the page mid-session loses its numbers.

No real session has been measured yet. What follows comes from reading the code.

### Cost

`spend.logic.ts` adds up the usage OpenAI reports, at prices read on 2026-10-31. Dollars per million tokens:

| Model                   | Audio in | Audio in, cached | Audio out | Text in | Text in, cached | Text out |
| ----------------------- | -------- | ---------------- | --------- | ------- | --------------- | -------- |
| `gpt-realtime-2.1`      | 32       | 0.40             | 64        | 4       | 0.40            | 24       |
| `gpt-realtime-2.1-mini` | 10       | 0.30             | 20        | 0.60    | 0.06            | 2.40     |

Transcription adds $0.0045 a minute. The table is a copy, so the panel is wrong if OpenAI changes its prices.

- Every response is charged for the whole conversation so far. A long session costs more per reply than a short
  one.
- Each finished response that calls tools leads to one more, so a question that needs one tool costs two.
- `VoiceSession` can stop at a spending cap, meant for automated checks. Thomas's sessions have none.

### Delay

After Thomas stops talking, the reply can't start until 500 ms of silence has passed. Then, for something that
needs
a tool: the first response, the tool's own reads, and a second response before they hear the result. Starting a
session waits for the microphone, key, socket and configuration in turn.

An answer reads the thread three times: when it is built, before it is handed over, and as it leaves. The last two
protect against answering a question that changed.

### Data use

The microphone streams for as long as the session is live and not muted, including silence: 48 kB a second of
audio,
64 kB as base64. That is about 512 kbit/s, or 3.8 MB a minute, going up. Replies use the same rate only while
there is
speech. On a home network this doesn't matter. On a phone it might.

### Where to look for improvements

None of these is approved. The first was offered to Thomas on 2026-12-22 and not chosen yet. Holding notes and
measuring sessions were on this list, and were built on 2026-12-24.

| Idea                                                   | Would help                                                   | Watch out for                                                                                     |
| ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| A higher speech threshold, or longer silence           | Background noise starting turns; pauses splitting a sentence | Longer silence delays every reply                                                                 |
| Join a sentence split by a pause                       | Two messages sent for one thought                            | It changes which turn an act belongs to, so it needs the full review                              |
| Limit how much history is kept                         | The cost of long sessions                                    | Truncating can lose the thread being discussed, and the cache with it                             |
| Try the mini model                                     | Cost: about a third for new audio, three quarters for cached | Tool use and judgment about whether Thomas asked; test before switching                           |
| Fetch the key while the microphone opens               | Start time                                                   | A refused microphone would then use up a key                                                      |
| Keep the session open while something is watched       | Results that take over 2 minutes are lost                    | An open session keeps streaming the microphone, and changes a limit Thomas set                    |
| Ask `getThreadProjection` for only the needed `fields` | Delay on long threads, and data on a phone                   | The slices skip the bounded snapshot; check their size and that recaps still know what is missing |

Choose from measured sessions, not from this table alone.

## Porting to another client

Voice runs in the web client, and in the iPhone app on the phone branch ([Voice on the phone](mobile-voice.md)). The phone
shares everything in `packages/tscode-shared/src/voiceMode`. Two copies of the gate would drift, and each would need its
own safety review, so a third client should pass its pieces to `createVoiceMode` too.

### Replace

| Web file                                                        | What the replacement must provide                                                                                                                                                             |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `voiceModeAudio.ts` and the worklets                            | 24 kHz PCM16 frames with capture times; playback by item with played reports; flush; mute                                                                                                     |
| `voiceModeSettings.ts`                                          | Secure storage for the token, not plain preferences                                                                                                                                           |
| `voiceModeReads.ts`, `voiceModeSender.ts`, `voiceModeLaunch.ts` | The client's own thread state, hide rules and commands, passed to the shared modules. On React Native also `fetch` from `expo/fetch`, for pasted files. Optional: `replies`, for stated needs |
| `voiceModeOpenThread.ts`                                        | Optional, as `openThread`: the T3 thread on screen now, `"nothing"`, or `"not-t3"` for another app's session                                                                                  |
| `voiceModeController.ts`                                        | One session for the app, tied to its lifecycle                                                                                                                                                |
| `VoiceModePanel.tsx` and the entry points                       | State, captions, cost, and the acts with how they ended                                                                                                                                       |

### Audio on a phone

- **One echo-cancelled path for both directions.** The canceller has to know what is being played. If the
  microphone and
  the speaker run through unrelated players, the assistant hears itself.
- **Played position is required.** A player that only says "finished" breaks interruption and the echo guard.
- **Latency changes with the route.** Speaker, earpiece, wired and Bluetooth differ, and the route can change
  during a
  session. Read it again on each change. An underestimate weakens the echo guard.
- **The echo guard still applies with headphones.** The code doesn't know the route. Relaxing it for headphones
  would be
  a safety decision.

### Decide before building

Leaving the app as something is sent, calls and Siri, changing networks (the socket drops, and there is no resume), locking the
screen, and cellular data. [What the phone chose](mobile-voice.md#the-rules-the-phone-adds).

### Check in the runtime

The shared files run in the phone app's JavaScript engine: key request, socket, tools and sends all worked in the
simulator on 2026-12-24. `toSorted` and `toReversed` are missing there, and lint refuses them in the shared package.
Recaps, snoozing and launches have not been run there. Recaps and snoozing rely on `Intl.DateTimeFormat` with time
zones.

### Prove it on a device

On the speaker, with the volume up, in a real room:

1. Let the assistant read something long and stay silent. No turn should start, and nothing should be sent.
2. Say "wait" over it. It should stop within about a second, and know which part was heard.
3. Ask for a new thread, then change one thing before saying yes. Only the changed one should start.
4. Say "wait, no" while it is reading a thread. No act should follow.
5. Answer a thread with several questions in one go.
6. Repeat 1 and 2 on Bluetooth, and after switching route during the session.
7. Leave the app right after a message is accepted, and see what the thread got.

## Testing

```sh
(cd packages/tscode-shared && vp test run src/voiceMode)   # the logic and the wiring
(cd apps/web && vp test run src/components/voiceMode src/components/settings/VoiceModeSettingsPanel.browser.test.tsx)   # web audio, fake WebRTC, the panel and the settings
vp run check apps/web/src/components/voiceMode   # from the repository root: format, lint and types
```

- **`session.logic.test.ts` is the important one.** It plays scripted server events through a fake socket and
  clock:
  reordered responses, interruptions, refused requests and late tool results. A bug in which turn a response
  answers
  should get a case there first.
- **`readTools.logic.test.ts`** covers what `read_thread` gives and refuses, on fake files. The requests in `reads.ts` have
  no test.
- **`gate`, `acts` and `proposals`** cover when an act is allowed, sent and refused.
- **The browser tests** cover the panel above a dialog, switching from voice only to full voice, helper setup, a queued send and refusal after a lock change.
- **Voice only** uses a fake peer and route. Check the real handshake, greeting, microphone, echo and
  switching in the Mac app before release.
- **No automated test** covers real audio, OpenAI, how the model follows its instructions, or the worklets inside a
  browser. The next section checks the instructions by hand. The rest needs a live session: [voice.md](voice.md#updating-t3)
  lists what to check.

A live check uses Thomas's key and can act on real threads, so it needs their agreement and a scratch thread.

### Asking the real model

`evals/voice-mode` speaks 13 requests to the real model, with the shipped instructions, tools and gates, and made-up threads.
A fake sender and launcher only record, so nothing can reach a thread. Each answer is judged by what voice did and by facts
planted in the threads, never by its wording. Run it by hand on a Mac before a voice release. It costs money, so CI never does.

```sh
node evals/voice-mode/run.ts --dry-run    # scripted models, no service: proves the test itself, in half a minute
node evals/voice-mode/run.ts --cap 2 --total-cap 10 --endpoint-file <file> --token-file <file>
```

- Results go in a new folder under `evals/runs/voice-mode`. Each row shows what voice said before a scripted yes,
  or its last words if there was no yes. Check those words and any launch prompt even when the answer scored as right.
- **Both caps are required:** one for the run, one for all runs in `~/.local/state/t3-voice-eval/ledger.json` together. They hold
  by the test's own high estimates, not by OpenAI. A response is asked for only if it would fit at its dearest, about $0.40 late
  in a session, with $0.10 to spare, so a run can stop that far below a cap. One whose cost OpenAI doesn't report counts in full.
- **One paid run at a time.** After a crash, delete `ledger.json.lock` if none is running.
- **A full run takes 11 sessions** of the shared 100 a day. `--only` asks fewer,
  `--repeat` asks each again. The model varies, so repeat a failure before changing an instruction for it.
- **A known gap** is reported apart: "this one", when voice asks something back and he opens another thread before he answers
  ([voice.md](voice.md#accepted-limits)).
- **"Look"** means a person decides from the transcript, mostly because voice asked something his scripted answer doesn't fit.
  **"Not run"** is trouble with the service or a cap, and says nothing about voice.
- **One difference from the app:** replies stop at 1,024 tokens, about 40 seconds of speech, so that the cap holds.
- **It doesn't cover** echo, being cut off, noise, a real person's voice, the phone's rules, how T3's state becomes voice's
  reads, or real sends.

A new request goes in `cases.ts`, with a script that does it right and others the dry run must catch.

## When something goes wrong

Voice writes no log. [Measurements](#measurements) show times and error codes, not what happened. The panel's
transcript and act list are the only record of that, and closing the panel or starting
again drops the captions (voice can still look the conversation up). Copy first: it gives up to 200 captions, more than the
card shows, then this conversation's acts still on the card and how each ended, and the codes of what was refused. After a
dropped connection the Mac keeps the captions and Copy alongside the acts.

| Symptom                                      | Likely cause                                                                                                                                                                                                                                         | Look at                                                 |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Voice asks again for something already asked | `maybe-echo`: his words over the assistant were its own. `not-heard`: no transcript within 2 s. `spoke-again`: a newer turn. `not-asked`: a note came in, or the response matched no turn. `read-since-asked`: thread text that was new to the model | `latestUserTurn`, `responseTurns` in `session.logic.ts` |
| "That thread isn't asking for a reply"       | An `answer` that picked an option, or the model misread `not-asked`. After a request, see `request-gone`                                                                                                                                             | `no-pending-request` in `ERROR_HINTS`                   |
| An answer is refused as changed              | The thread asked something new, someone else answered it, or reading it again failed                                                                                                                                                                 | `questionsRead`, `questionSignature`                    |
| It gives a reason that isn't in the code     | The model made it up; the code is all it was given                                                                                                                                                                                                   | `ACTING_INSTRUCTIONS`                                   |
| It interrupts itself                         | Its own audio is reaching the microphone, for 800 ms or as four words it didn't say                                                                                                                                                                  | Echo cancellation, speaker volume                       |
| It answers noises                            | They were transcribed as words. In quiet any word is answered, unless the model stays silent                                                                                                                                                         | `SERVER_VAD`, `#decide`                                 |
| It ignores something he said over it         | A short phrase that neither stops nor answers it, or its transcript failed                                                                                                                                                                           | `wordsOverVoice`, `turnsIgnored`                        |
| It picks the wrong thread                    | Word matching favored another title                                                                                                                                                                                                                  | `findThreads` scoring                                   |
| It never leaves "Connecting…"                | An unanswered microphone prompt. The other three steps give up within 15 s each                                                                                                                                                                      | [Starting](#starting)                                   |
| "Voice disconnected" partway through         | The socket dropped                                                                                                                                                                                                                                   | Start again; there is no resume                         |

The model's own choices can't be read back from the code. When reporting a cause, say whether it was seen in the
transcript or worked out from the source.
