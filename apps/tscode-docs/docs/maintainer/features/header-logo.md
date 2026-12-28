---
title: "Header logo"
description: "The TS logo at the top of the sidebar, and its color."
---

# Header logo

Code is marked `tkstang/header-logo`. Web and desktop only. Thomas asked for it on 2026-12-28.

**Why.** The header should say which app this is: Thomas wanted his TS logo there instead of T3's mark
(dec_mvitm6ld3n5y), in a color he can change himself (dec_qj42llbn3gba).

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision and update this page in the same change.

- The logo stands before "Code" in the sidebar's header. Its link is called "TS Code home".
- **Settings → Custom T3 → Sidebar → Logo** has Green, the default, and Text color. It is saved per device.
- **Over header artwork it is always white,** whichever is chosen, as the text there is.
- T3's mark stays wherever it means T3, such as tool activity and Wrapped.

## How it works

`components/TsMark.tsx` draws the logo in the text color around it. `SidebarBrandMark` in `SidebarChrome.tsx` adds the
`--ts-logo` token from `index.css`, which has a green for light and one for dark. `sidebar/logoColor.ts` keeps the
choice in `tscode:logo-color:v1`.

## Updating T3

Upstream files it edits: `SidebarChrome.tsx`, `index.css` and `settingsSearch.ts`. After an update, look at the header
in light and dark, with and without artwork, and in both colors.
