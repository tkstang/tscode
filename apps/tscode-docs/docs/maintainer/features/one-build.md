---
title: "One build"
description: "The edits that make features fit each other and belong to none of them."
---

# One build

Since 2026-12-23 everything ships in one build (dec_zpxah5cgdcwh, in the `custom-t3` Meta). Blocked threads,
the new sidebar and voice each had a build of their own, and Thomas had too many to work through and test at
once. They asked for everything in one build, to iterate from there. This replaced the 2026-12-20 decision to
keep voice in a separate build while Thomas tested it. Since 2026-12-24 that build is `main`
(dec_scwjbvc4u46v).

This page covers the edits that make features fit each other and belong to none of them. Except where a decision
is named, these are agent calls.

- **Bulk send** takes a thread blocked on a reply, since a message is what it waits for
  (dec_ivd3v4sgkddl, [reply-asks.md](reply-asks.md)).
- **The Space menu** has Blocked from all Spaces beside Needs you from all Spaces (dec_yaygzmsxodlc,
  [every-space.md](every-space.md)), and dots, hat, nests and Spaces settings say "needs you".
- **A Blocked row's mark** says it is blocked on a reply, not that something has to be done.
- **Voice's "What's waiting on me?"** leaves out threads that are only Blocked, since voice names
  open requests only.
- **The sidebar footer** narrows its buttons sooner, since the Captains hat and the waveform are both there, and
  most when a warning shows beside them.
- **The startup error page** files its bug report on the fork (`ISSUE_URL` in `apps/web/src/lib/bootError.ts`),
  since the fork may be what failed. Thomas chose this on 2026-12-24. Its download and triage links stay T3's.

## Known gaps

- Esc in the Captains view ends a running voice session instead of closing Captains. Voice takes Esc first by decision (dec_f5p464jrlz4w); Thomas hasn't said which should win here.
- At the narrowest sidebar width, a warning and an update button together still run past the footer's edge.
