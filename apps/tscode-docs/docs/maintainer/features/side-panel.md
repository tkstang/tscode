---
title: "Browser side panel"
description: "An extension that chats with T3 beside the page you are on, and what its threads start with."
---

# Browser side panel

A Manifest V3 extension for Ardia and any Chromium browser from version 116. Its side panel starts and continues T3
threads, on the subscriptions a T3 server already has, and can attach the open page. Code is marked `tkstang/side-panel`. Decisions live
in the `t3-side-panel` Meta (`dec_…` below).

**Why.** Thomas uses Ardia as his non-work browser and missed a side panel that runs on his own subscriptions
(dec_taestp26xwre in `tscode`).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and ask
> Thomas. When he agrees, record the new decision in the Meta and update this page in the same change.

## How it is built

- **It is T3's whole web client, not a separate chat.** T3 has a hosted mode, for a page that no T3 server serves and
  that pairs with servers instead. The extension is that build, plus a thin layer in `apps/web/src/extensionPanel/`.
  That layer runs only when the page's address starts with `chrome-extension:`, so the same code changes nothing in the desktop's build.
- **The T3 server is as T3 ships it.** Everything here uses what the server already offers.
- **Packing:** extension pages can't run inline scripts, so `apps/browser-extension/pack.mjs` moves those of `index.html`
  into files, in the packed copy. The `index.html` in `apps/web` stays as it is.
- The manifest's `key` gives the extension the same ID in every folder, which keeps its pairing and settings when the
  folder moves. It is a public key. A web store would assign its own. Another unpacked copy with this key in the same browser
  profile is the same extension to the browser, so it shares the pairing: load only copies you trust.

## Building and updating

`fork/build-side-panel.sh [folder]` builds the unpacked extension, by default into `apps/browser-extension/dist`. It
replaces only a new or empty folder, or an earlier build of this extension, which stays until the new one is in place. It
tells a build from the source folder by `version_name` in the manifest.

**Installing TS Code updates it too.** After `fork/install.sh`, `fork/install-side-panel.sh` replaces the build in
`~/Code/t3-side-panel` on each of those Macs that already has one there. Keep the browser on that folder; several browser
profiles can load the same one. For a Mac's first time, copy the folder there yourself.

The new build shows the next time a panel opens. One that stayed open usually reloads by
itself when it needs a file the old build had; if a page there fails to load, close the panel and open it again.
Only a change to `manifest.json` or `background.js` needs **Reload** on the browser's extensions page, once per profile. The
version there is T3's as of the last load: `0.1.19.6833` is nightly 6833. `BUILD-INFO.txt` in the folder names the build itself.

An older panel keeps working with a newer T3 until T3 raises its protocol version, and then says that it needs an
update. Smaller changes in T3 can still break a feature, so don't leave it behind for long.

To load it the first time: turn on developer mode on the extensions page, choose **Load unpacked** and that folder,
then open the panel from the toolbar and pair it with `t3 pair`.

## Behavior

| Behavior                                                                                                                                     | Why                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| The toolbar button opens the panel with `openPanelOnActionClick`.                                                                            | Ardia 0.2.53 opens it no other way. Such a click gives no access to the page.                                                 |
| **Page** asks for access to all sites on its first use, then attaches the selected text, or else the page's text, as a file. It never sends. | Because of the row above, the extension has to ask itself.                                                                    |
| The file starts with a line that calls the rest untrusted. The address has no query or fragment.                                             | A page can hold instructions for the agent, and an address can hold a login. The label is advice to the agent, not a barrier. |
| The file is named after the site, such as `Page - example.com.txt`. The page's title is only inside it.                                      | The agent reads the name outside the file, where the untrusted label doesn't cover it.                                        |
| An attached page is uploaded to the T3 server at once, like any attachment. No model gets it before the message is sent.                     | It is how T3 handles attachments.                                                                                             |
| Two buttons sit beside the sidebar toggle on every page: **New chat** and **Panel settings**. The header leaves the project out.             | They have to work at 360 px, also when nothing is connected.                                                                  |
| The panel reopens on the last thread. When that is gone, or its server is away, it says so and offers a new chat.                            | A blank page looks broken.                                                                                                    |
| Until the Access setting is changed, panel threads start with T3's own level. There is no warning.                                           | dec_4yfs7zwwoehi                                                                                                              |

## Settings

**Panel settings** holds what new threads start with. It is saved in the extension's storage, so each browser has its own.

- **Project:** none by default. With several servers a place has to be chosen, because a project belongs to one of them.
  When the chosen server or project isn't there, the panel says so. **It never starts the thread somewhere else.** Picking
  another project in T3's sidebar still works for one thread. New chat marks its draft as placed by hand, so T3's load
  balancing doesn't move it to another computer with the same repository.
- **Thread group:** none by default. A server with Thread groups off ignores it, and the setting says so.
- **Access:** T3's default until changed (dec_nkzz4iznd72g). The picker on each thread stays, but New chat
  forgets a level picked in a draft that was left empty.
- **Title prefix:** T3 writes a title after the first message, and a rename before that stops it. So the panel waits until the
  title is there and renames once. Threads still waiting are remembered for a week, so one started just before the
  panel closed gets its prefix the next time. A thread that was renamed by hand is left alone. A thread that T3
  writes no title for gets none, such as one started from Home's pull requests.
- **Custom instructions:** sent with the first message of every thread the panel starts, and shown there as **Side panel
  instructions**, which opens to the full text. A message that is a command, such as `/compact` or `/goal …`, goes as
  typed, without them.

### How the instructions travel

They are message context, the way T3 sends a review comment, and not part of the message's text. The server writes the
title from the text and the names of attachments, so of the instructions it sees only the words "Side panel instructions". It adds the context to what every provider gets,
so Claude and Codex both read them in full. A review comment is the one kind of context that
holds the user's own words and that every T3 client, the phone included, can show. A file would need the agent to open
it, and plain text would be part of what the title is written from.

T3 drops a context record that breaks its schema without a word. The test checks one at the full length.

## Updating T3

Edits in upstream files, each a line or two:

- `appInit.tsx`: addresses after `#`, and the start of the panel's own services.
- `state/threads.ts`: wraps `threadEnvironment`, so the first send of a new thread gets the instructions, unless it is a command, and later the prefix.
- `hooks/useHandleNewThread.ts`: the group, and an option that keeps the draft on its server. `components/ChatView.tsx`: the access level.
- `lib/chatThreadActions.ts`: New thread goes through the panel's start page.
- `components/AppSidebarLayout.tsx`: the two buttons. `components/chat/ChatHeader.tsx`: no project in the header.
- `components/chat/ChatComposer.tsx`: the Page button.
- `components/ThreadRouteView.tsx`: a notice where T3 shows a blank page while a thread can't load.

In the fork's own files: `components/home/HomeStartupGate.tsx` shows the panel's start page instead of T3's draft, and
`components/home/homePullRequestStart.ts` starts threads with the panel's access level and group.

What can break without a conflict:

- The build fails when `index.html` has a new kind of inline script.
- `titleRenamed` must still be `false` once T3's title is done, and `true` after a rename.
- The two buttons make room for themselves with `--workspace-titlebar-control-gap`.

Check after an update: pair, send with a prefix and instructions set, close the panel at once and open it again. The title
has its prefix and the instructions open from the message. Then stop the server and press New chat.

## Known gaps

- Not translated, like the rest of the fork.
- A page that the browser protects, such as its settings, the web store or a PDF, can't be attached.
- Text inside frames on a page is left out.
- A thread that starts with a command never gets the instructions, also not with its next message.
- The unpacked folder is about 163 MB, mostly document viewers and fonts.

## Key files

- `apps/web/src/extensionPanel/`: `panelThreads.logic.ts` has the rules and `pageCapture.ts` what a page may contain, with tests for
  both in `sidePanel.test.ts`. `panelSettings.ts` is what is stored, under `tscode:side-panel:…`.
- `apps/browser-extension/`: the manifest, the background script and the packer.
