---
title: "The shared copy of your Spaces"
description: "What Macs and a phone share through the private service, and how the last complete copy is protected."
---

# The shared copy of your Spaces

The phone needs the same [Spaces](spaces.md) as the desktop, but each device chooses which Space to open.
A Mac that [edits](edit-spaces.md) sends a complete copy to a separate private service. A [following Mac](follow-spaces.md)
reads it. A connected phone with the write token can edit Spaces, group links and superpins. Pairing with each T3 environment is still required to see its threads.
See [The phone app](../../consumer/phone.md) for setup.

## What crosses the network

Sharing defaults to off.
The optional Node service in `fork/mobile-sync/` listens on loopback. Follow its README for private HTTPS,
allowed origins and separate read and write tokens. Treat the snapshot as private project data.

The version 1 snapshot contains permanent Spaces and their membership, grouping mode and overrides,
hidden items and rules, and the Automations Space switch. It excludes thread messages, temporary Spaces,
device selection and Blocked dismissals. Which group sits inside which goes in a second document at `/groups`,
because installed iPhone builds reject a snapshot with a field they don't know. Only a Mac that already shares can send an empty list: after its last permanent Space was
removed, or by Undo after making the only permanent Space from a temporary one. Group links are sent once there has been one.

[Superpins](superpin.md) travel separately in display order at `/superpins`, so existing readers of `/spaces` keep working.

Macs share [thread nests](thread-nesting.md) separately at `/nests`. Older clients replace whole documents
and reject unknown fields. The phone only reads this one. A 404 from an older service means no nests there. [Thread icons](thread-icons.md) use a separate document too. The phone does not display them yet.

[Space and request snoozes](snooze-space.md) travel separately at `/need-snoozes`. Phone build 31
reads this document when the service offers it and can change it with the write token.

## Changes from the phone

Keep the single device-only keychain entry compatible with earlier installs. Before replacing it, read and
validate the candidate snapshot. The cache cannot tell which token is saved. A GET with `Spaces-Accepted`
identifies the write token, even if the header is empty. Only write when that GET also says
`Spaces-Versions: required`, so an older publisher cannot overwrite the edit. A read token still works for all three documents.

The menu uses the snapshot's project grouping and overrides. A phone folder can cover several shared
projects. Offer them individually and check direct membership only. A thread matches by id across hosts.

The [new chat picker](new-thread-picker.md#on-the-phone) adds a project immediately. It waits
for confirmed thread creation before adding an individual thread by its actual id.

The same writer handles permanent Space creation, membership and explicit hides in `/spaces`, ordered
keys in `/superpins` and nesting in `/groups`. A tap reads the target document and applies one explicit
change to that copy. Send its own ETag in `If-Match`. Only a missing companion document can start
empty, using `If-None-Match: *`. A 412 starts over with a fresh read, up to three sends in total.
After a lost answer, read once and check the intended result without resending. A new Space keeps
one ID across attempts, even when another writer takes the name.

All three share a busy guard. Never queue a change or publish cached data. Update the corresponding
cache on confirmation and discard older reads. Preserve the Mac’s omitted empty lists, color
assignment and group returns so an editor can adopt the result without writing it back.
[Subgroup creation](group-nesting.md#ports) spans separate saves and T3 commands.

## What to preserve

- A Mac sends only what storage and the open window agree on (`storedSpaceSnapshot`). The two storage keys must
  represent one complete edit. Switching views must leave those definitions intact.
- The write token stays encrypted in the browser profile using a key bound to that profile. Scripts running
  in the profile can still use it. Keep the endpoint and credentials out of logs and the repository.
- The web client re-exports the Space model and membership rules from `packages/tscode-shared/src/mobileSpaces/`.
  Keep the snapshot parser compatible with installed readers and the running service. See [Phone builds](../phone-builds.md)
  before changing the format or merging a new nightly into the phone branch.

An older service omits CORS headers on unknown routes. In a web client, check for `Spaces-Nests: 1` on
`GET /spaces` before requesting nests.

## Versions and older copies

The service gives each document a version and keeps the 50 copies before the current one, so that several Macs can
[edit](edit-spaces.md) without overwriting changes they haven't seen. Older builds could also publish from one Mac, without
versions. The service refuses that once it is told to require them. Its README has the headers and files. An older copy goes back with
`restore.ts` beside the service, never by renaming a file: only the service can tell when someone changes the document at that moment.

- **Versions travel in headers.** Installed readers reject a document with a field they don't know.
- **A version is a random id for each accepted write, not a hash of the content.** Otherwise a late request could
  be accepted after a change was undone or the same content was sent again.
- **The document is the truth, not the version file.** The service compares the two on start and on each request. So a crash halfway through a
  write, a document replaced by hand and a write by the older service all end with a version that fits the document.

## Check a change

Run `fork/check.sh` for the web client, shared runtime and isolated service tests. With disposable profiles
and synthetic data, choose **Edit**, rename a Space, take the service offline, edit again and reconnect. Check that the phone
gets the latest edit and keeps its own selection. Choose **Off** and confirm that later edits stay local.
