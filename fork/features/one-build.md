# One build

Branch `tkstang/one-build-<nightly>`, cut from `tkstang/custom-<nightly>` after voice, so it always merges last.

Since 2026-12-23 everything ships in one build, `custom-<nightly>`. The new sidebar and voice had been builds
of their own, and Thomas had too many to test. New work starts from `tkstang/custom-<nightly>` on its own
feature branch and merges back; no feature gets a build of its own.

This branch holds the edits that make features fit each other and belong to none of them. Keep them here, not
in a merge commit: `fork/port.sh` carries feature commits to the next nightly and drops anything else.

- **Bulk send** takes a thread blocked on a reply, since a message is what it waits for.
- **The Space menu** has Blocked from all Spaces beside Needs you from all Spaces, and dots, hat, nests and
  Spaces settings say "needs you".
- **A Blocked row's mark** says it is blocked on a reply, not that something has to be done.
- **Voice's "What's waiting on me?"** leaves out threads that are only Blocked.
- **The sidebar footer** narrows its buttons sooner, since the Captains hat and the waveform are both there, and
  most when a warning shows beside them.

## Known gaps

- Esc in the Captains view ends a running voice session instead of closing Captains. Voice takes Esc first by
  decision (V3); Thomas hasn't chosen between them.
- At the narrowest sidebar width, a warning and an update button together still run past the footer's edge.
