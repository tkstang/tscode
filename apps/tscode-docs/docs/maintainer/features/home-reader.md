---
title: "Home Reader"
description: "Waiting sessions from other coding apps in Home's Inbox."
---

# Home Reader

Code is marked `tkstang/home-reader`. It lists Orca and super.engineering sessions that wait on Thomas in
Home's Inbox (see [home-inbox.md](home-inbox.md)), read from Switchboard's owner service.

Thomas wants one screen for what needs them. A chat waiting in another app is rare, but it is what
Home should catch, even though Home can't open it (2026-12-21, dec_5wbich7v6if2). With these rows,
and the [recaps](home-recaps.md), Switchboard's own desktop inbox can retire (dec_aify5i3ondat).

Switchboard owns the contract and the design: its `home-reader.md` page, which Thomas approved on
2026-12-21, is the "design" below, and both decisions above are in the `switchboard` Meta. Decisions
about how Home looks go to Thomas and are recorded in the `tscode` Meta.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. Contract questions go to Switchboard's Area thread, not here.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                  | Decision                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| With no endpoint set, Home looks as it did before, apart from the options button and [blocked threads' own words](home-recaps.md).                                                                                                                                                                                                                                                                                        | Switchboard design §5                   |
| Home asks `GET <endpoint>/reader/home` with `Authorization: Bearer <token>` once when Home opens, then every 15 s while Home is open and the window is visible. T3 threads never wait for it; a failed request keeps the last answer.                                                                                                                                                                                     | Switchboard design §3, §5               |
| Rows show title, app, project, machine and how long the session has waited. Question, approval and request list after T3's own waiting rows, before stopped runs; finished lists after T3's own results. The longest wait comes first in each. They hold still like every row ([home-inbox.md](home-inbox.md)). Only waiting sessions count in the Inbox tab's number, not finished ones.                                 | Switchboard design §5                   |
| Selecting a row shows where to find the session. Home can't open it or show its text, so Enter, Z, Settle and Pin do nothing on these rows.                                                                                                                                                                                                                                                                               | Switchboard design §5, dec_5wbich7v6if2 |
| **Hide until it changes** hides a row until its kind or start time changes. A session that leaves and comes back shows again, unless the answer said it was cut off. The options button's **Show N hidden sessions** brings them all back.                                                                                                                                                                                | Switchboard design §5                   |
| Rows dim when Switchboard marks them stale, and all dim while Switchboard isn't answering. Notes above the list say when Switchboard is down, starting or refusing the token, when a machine or app couldn't be read, or only some of its sessions, and when rows were left off.                                                                                                                                          | Switchboard design §5                   |
| Home's options button (it replaced the ⋯ menu) and Settings › Custom T3 › Home place these rows: **Mixed in** (default), **Own group** ("Other apps", after the results) or **Hidden**, which also stops the reads unless [recaps](home-recaps.md) need them. The button shows these choices once an endpoint is saved. It also has Open on start and the shortcut hints. Settings also holds the endpoint and the token. | Switchboard design §6, dec_5wbich7v6if2 |
| All of it is per device, in page storage. A saved token is never shown again; Settings offers Replace and Remove. Removing it clears the rows and shows a note.                                                                                                                                                                                                                                                           | Switchboard design §6                   |

## How it works

`homeReader.ts` keeps the settings in `localStorage` with its own listener set (like the voice
settings), and the latest answer in a small zustand store that outlives Home, so switching pages
keeps rows on screen. `useHomeReaderPolling()` runs in `HomePage.tsx`. Any change of endpoint or
token, in this tab or another, drops the stored answer, aborts the request in flight and ignores
late answers (`syncCredentials`), and the Inbox drops the rows it holds from the old ones. The store changes only when what Home shows changes: answers are
compared without `generatedAt`, which Switchboard renews on every refresh, and a repeated failure
sets nothing. Requests send no cookies or referrer and refuse redirects, so the token never
follows one. `homeReader.logic.ts` holds parsing, placement, hiding and the notes;
`homeInbox.logic.ts` ranks its rows with T3's own, so both kinds share the held list and the filter.

The same endpoint and token also read and close the questions agents leave open, from another route and with its own reader:
[needs-you-panel.md](needs-you-panel.md).

## Known gaps

- A newly saved token is used on the next poll, up to 15 s later.
- A hidden row with no start time (most super.engineering rows) stays hidden if it is answered and
  asks again while Home is closed, since no read saw it leave. Show hidden sessions brings it back.

## Key files

- `apps/web/src/components/home/homeReader.ts`, `homeReader.logic.ts` (tests in
  `homeReader.logic.test.ts`), `HomeReaderPreview.tsx`, `HomeOptionsMenu.tsx`; the merge in
  `homeInbox.logic.ts`, polling and the count in `HomePage.tsx`.
- `apps/web/src/components/settings/HomeSettingsPanel.tsx`, route `_chat.settings.home.tsx`, and
  the `/settings/home` entries in `settingsSearch.ts`, `SettingsSidebarNav.tsx` and
  `SettingsScopeSentence.tsx`. Regenerate `routeTree.gen.ts` rather than hand-merge.

Storage, per device: `localStorage["tkstang:home:reader"]` (`{endpoint, token, placement}`) and
`localStorage["tkstang:home:hidden-sessions"]` (session id to `kind|since`).
