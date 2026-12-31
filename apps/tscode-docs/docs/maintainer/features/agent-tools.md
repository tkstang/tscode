---
title: "Agent tools"
description: "How an agent changes shared pins and nests on request and undoes a change safely."
---

# Agent tools

An agent can arrange threads when the user asks (dec_6kepn5wpyxvd). The Spaces service owns
the five tools, their rules and the data. A gateway lists them and passes calls through.
That keeps one contract for every computer and lets the service read, check and write in
one turn of the Node event loop. Another device cannot slip a change between those steps.

The [service guide](https://github.com/tkstang/tscode/blob/main/fork/mobile-sync/README.md)
covers setup and a read-only example. The separate agent bearer opens only the MCP route.
It cannot change Spaces, hidden items, crews, group membership or group order.
A gateway may omit server instructions, so each tool repeats the requirement for a user request
(MCP design rule G1 on shared guidance).
The optional `tscode.app/caller` label in request metadata is for attribution alone.

## What a saved choice means

`read_arrangement` returns the ordered [superpins](superpin.md), manual placements and
detaches, and links between groups. Filter by a thread or group to include both sides
of a relationship. A thread key starts with the computer's environment ID and a colon.
The rest is the thread ID, which can contain more colons. Pages hold at most 25 choices
and 32 KiB of item JSON. Keep the filter and pass `nextOffset` as `offset` until it is null.
A page is complete only if it contains the whole result. Start again if a writer intervenes.

A receipt confirms what the service saved. Its `unchecked` list says what to verify before
telling someone where the app shows it. The service has no connection to T3's thread servers.

- `set_superpin` keeps the usual row and adds a fixed one. An existing pin keeps its place
  unless given a different superpin to precede. A regular T3 pin can reappear on removal.
  Only T3 can take that pin off. Check that the thread exists, is unarchived and passes the
  Space and filters.
- `set_thread_nest` changes the usual row even when the thread is superpinned.
  It rejects manual cycles and extra levels. Detach suppresses the recorded starter.
  Default clears a manual choice. At 2,000 entries, new choices replace the oldest clears
  first, just as in the app. An offline device can then bring an old choice back.
  [Thread nesting](thread-nesting.md) also depends on the starter, group, regular pins,
  status, visibility and display settings. A captain's tile and crew stay as they were.
- `set_group_nest` links or unlinks [two levels of groups](group-nesting.md).
  Verify each group's live members in T3. The service must consider even a saved link
  to a dissolved group because it cannot distinguish one from a group on another computer.

## Lost replies and undo

Every write uses the same version, history and accepted-send mechanism as [Edit](edit-spaces.md).
One fixed sender identifies the service's agent writes. The change ID doubles as the send ID.
The receipt and hashes of the request key and intent travel in the document's version entry.
After a crash the document hash selects both the version and its receipts together.
Keep these out of the app document so existing readers can still parse it.

Each document retains its last 64 agent writes without a time limit. A retry returns the original
receipt even after another device edits the document. Reusing a retained key with another intent
returns `REQUEST_CONFLICT`. After eviction or manual repair, read before acting again.
Because the retry guarantee is bounded, writes set `idempotentHint` to false
(MCP design rule A1 on annotations).

`undo_change` checks the affected group link, the thread choice and its stamp, or a superpin's
immediate neighbors. Removal requires the pin still to be absent. Undo restores the pin
before its old successor, or after its old predecessor if it was last. A missing anchor,
changed position or previously undone receipt gives `UNDO_CONFLICT`. The old choice must
still be legal. Undo gets its own receipt. Use that receipt to reverse the undo.
For groups and superpins, the service cannot distinguish an identical choice made again
in the app from one that never changed.
Tool errors carry `isError` and a structured `ok: false`, `code` and `message`.

## Check after an update

Run `node --test fork/mobile-sync/server.test.ts`. With a disposable service and an Edit client,
nest a superpin's usual row, link two groups, refresh and check all three choices. Retry a lost
reply after restart. Move the pin in the app and check that undo refuses to overwrite the move.
