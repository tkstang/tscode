---
title: "Publish Spaces"
description: "How one desktop profile shares Space definitions with a phone and protects the last complete copy."
---

# Publish Spaces

The phone needs the same [Spaces](spaces.md) as the desktop, but each device chooses which Space to open.
One desktop profile owns the definitions. It sends a complete copy to a separate private service.
To change them on several Macs, use [Edit Spaces on each Mac](edit-spaces.md), which sends the same documents.
A phone or [another Mac](follow-spaces.md) can read that copy. Pairing with each T3 environment is still required to see its threads.
See [The phone app](../../consumer/phone.md) for setup.

## What crosses the network

Publishing defaults to off. Use one writer because each successful upload replaces the previous copy.
The optional Node service in `fork/mobile-sync/` listens on loopback. Follow its README for private HTTPS,
allowed origins and separate read and write tokens. Treat the snapshot as private project data.

The version 1 snapshot contains permanent Spaces and their membership, grouping mode and overrides,
hidden items and rules, and the Automations Space switch. It excludes thread messages, temporary Spaces,
device selection and Blocked dismissals. Which group sits inside which goes in a second document at `/groups`,
because installed iPhone builds reject a snapshot with a field they don't know. A new profile cannot publish an empty list. Removing the last
permanent Space from an active publisher can clear the list, as can Undo after making the only permanent Space from a temporary one.
Group links are sent once there has been one.

[Superpins](superpin.md) travel separately in display order at `/superpins`, so existing readers of `/spaces` keep working.

## What to preserve

- The publisher in `apps/web/src/components/sidebar/spaces/spacePublisher.ts` waits for settings to load.
  It compares saved Space definitions and dots with the open window before publishing. The two storage
  keys must represent one complete edit. Switching views must leave those definitions intact.
- Web Locks serialize sends across windows. The publisher saves a pending marker before a request and a
  content hash after success. If a response is lost, even an edit back to the previous value must be sent.
- The write token stays encrypted in the browser profile using a key bound to that profile. Scripts running
  in the profile can still use it. Keep the endpoint and credentials out of logs and the repository.
- The web client re-exports the Space model and membership rules from `packages/tscode-shared/src/mobileSpaces/`.
  Keep the snapshot parser compatible with installed readers and the running service. See [Phone builds](../phone-builds.md)
  before changing the format or merging a new nightly into the phone branch.

Update the running service before installing a build that sends a new document. An older service answers
without CORS headers, and the settings page then says it can't reach the endpoint.

## Versions and older copies

The service gives each document a version and keeps the 50 copies before the current one, so that several Macs can
[edit](edit-spaces.md) without overwriting changes they haven't seen. Publishing sends no version, so the service refuses
it once it is told to require them. Its README has the headers and files. An older copy goes back with
`restore.ts` beside the service, never by renaming a file: only the service can tell when someone changes the document at that moment.

- **Versions travel in headers.** Installed readers reject a document with a field they don't know.
- **A version is a random id for each accepted write, not a hash of the content.** Otherwise a late request could
  be accepted after a change was undone or the same content was sent again.
- **The document is the truth, not the version file.** The service compares the two on start and on each request. So a crash halfway through a
  write, a document replaced by hand and a write by the older service all end with a version that fits the document.

## Check a change

Run `fork/check.sh` for the web client, shared runtime and isolated service tests. With disposable profiles
and synthetic data, check that publishing starts only after opt-in. Rename a Space, take the service offline,
edit again and reconnect. Check the phone gets the latest edit and keeps its own selection. Stop publishing
and confirm later edits stay local.
