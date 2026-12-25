---
title: "Metas panels"
description: "Read a thread’s Meta, follow related work and browse its files beside the chat."
---

# Metas panels

Code is marked `tkstang/metas-panels`. A thread can lead a Meta or contribute to one. Showing the
last checkpoint and outstanding work in thread details makes it possible to pick up the thread
without asking an agent to repeat the handoff.

A council agreed on the design on December 25, 2026. That day Thomas answered three questions.
A reader token can read every Meta. Version means the Meta’s revision. A linked row must offer
both the Meta and its leading thread. Thomas has not approved the built version.

## Reading a thread

Save the private reader address and a reader token under **Settings › Custom T3 › Home › Metas**.
Until both are saved, the client makes no requests and offers neither panel in the launcher.

- A match needs the exact environment and thread IDs from the recorded thread link. A lead wins
  over a contributor, then the newest attachment wins. A thread with no open match has no section.
- Move or hide the section like any other part of thread details. It scrolls with the card so it
  cannot crowd out the controls. Only the name row survives compact mode. Essential mode omits it.
- The name opens **Meta Details** (I in the panel launcher). The folder opens **Meta Files** (E).
  Checkpoint, rollup, tasks and the remaining links jump to their parts of Details. Blocked work
  comes first. The rollup starts folded. The footer shows the revision and a count of waiting
  messages, including acknowledged messages. It never shows their text.
- The section shows two links, parents first, then open children by recent activity. In both
  places the linked name walks to another Meta, with Back, and Files follows. Only the thread
  button changes the conversation. Right-click or press Shift+F10 for both actions and Copy thread
  link. A linked environment can show the thread through its peer. An unreachable thread still
  offers a link to copy. A missing link says “No thread link”.

## What stays private

The token grants read access to **all Metas and their files**. Files may include sensitive material
omitted from Details. Use a separate revocable reader token per device. Settings checks for
`metas_reader_` before saving, offers Replace and Remove, and forgets the token on an address change.
Only HTTPS and loopback HTTP are accepted. Reads send no cookies or referrer and refuse redirects.

The address and token live in this browser’s `tkstang:metas:reader` storage entry. Replies, selection
and Back history stay in memory. The ordinary panel stores persist only the two singleton tab IDs
and kinds for this feature. Both stores use distinct versions because Zustand skips migration when
versions match. A previous build then runs its existing unknown-kind filter on downgrade.

A thread opening can fetch the index once a minute. Only visible Metas UI in a visible window keeps
polling. Details follow revision changes. Two concurrent reads leave room for other devices on the
four-slot service. A busy service gets one quick retry. Outages dim the last answer and show its age.
A refused token clears answers and reports the problem in Settings and open panels. Closing a Meta
removes its section and leaves “Closed” in an open panel.

## Files and links

Checkpoint and rollup links start at the Meta root. Links in files start in the containing folder.
All three use the displayed workspace commit so a later edit cannot silently change the target.
Paths escaping the Meta are inert. Thread links use T3 navigation and web links use the usual browser
preference. Only local raster images load, through the reader. HTML and SVG files appear as text.
The generated records folder loads separately when expanded.

## Harbor demo

With Node 24, run `node fork/demo/metas-reader.mjs --threads /tmp/harbor-threads.json`. The file
maps demo links to aliases, for example `{"t3-thread://v2/demo/chat":"release"}`. Other aliases are
`harbor`, `retries`, `calendar` and `pilot`. A value can also be
`{"alias":"release","role":"contributor"}`.

The stand-in listens only on loopback, by default at `http://127.0.0.1:8023` with the invented
token `metas_reader_demo`. Override with `--port`, repeated `--origin` and `--token`. Use only demo
credentials. Pass `--state-file /tmp/harbor-state` to change behavior between reads. Put one word in
that file, `ready`, `away`, `refused` or `closed`. The last closes the release project.
