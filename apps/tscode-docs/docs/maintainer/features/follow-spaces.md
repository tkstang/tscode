---
title: "Follow your other Macs"
description: "How a desktop only shows the shared Spaces, and why it can't edit them."
---

# Follow your other Macs

A Mac can follow [the shared copy](mobile-spaces.md) of the Spaces, so its sidebar lists the same things as the Macs that
[edit](edit-spaces.md) them (dec_v5m4yw3mg724). A follower refuses edits to what it copies.

## What it copies

| Follows the shared copy                                               | Stays this Mac's own                             |
| --------------------------------------------------------------------- | ------------------------------------------------ |
| Permanent Spaces, with their members, order, colors and icons         | Temporary Spaces                                 |
| Hidden projects, threads and rules                                    | The open Space, narrowing and swipe              |
| The Automations Space switch                                          | Filters, dot settings and machine names          |
| Project grouping                                                      | Thread folds, nesting switch and launch links |
| [Groups inside groups](group-nesting.md) and [superpins](superpin.md) |                                                  |

[Thread nests](thread-nesting.md) follow separately when the service supports them. Follow shows the
shared choices read-only and keeps this Mac’s own choices for Off or Edit.

It reads on load, when the window gets focus, after sleep or reconnecting, and every minute while the window is visible.

## What to preserve

- **A Mac is off, follows or [edits](edit-spaces.md), never two of them** (dec_jwklzdwtxha6). Both use one Web Lock and
  one saved token. They keep the names of publishing, which went away, because another name would lose the saved tokens.
- **The token stays saved in every mode.** Only **Forget token** removes it.
- **Following replaces what this Mac has, so it asks first** when that isn't what the service has (`spaceSharing.ts`). Arrow
  keys alone can move the choice, so it must never replace anything unasked.
- **Nothing unless all three documents can be read.** A 404 for group links or superpins leaves the local copy
  alone. The documents are sent one after the other, so one can be a refresh ahead. An older service answers without CORS headers,
  which reads as unreachable: update the service before following.
- **One window at a time.** A refresh holds a Web Lock and applies its answer only if storage still has the id written when
  following started, so a slow window can't bring back an older copy or undo a stop.
- **Edits are refused in the store, not in each menu.** `sidebarSpacesStore.ts` compares what an edit would change
  and drops it with a notice. An adopted copy goes through `setState`, which skips that check. An action that shows its own
  success notice, or changes something first, calls `refuseFollowedEdit` itself.
- A new temporary Space may not give an older Space its first color here, as it does elsewhere. That would be a refused edit.
- Stopping keeps the last copy.

## Known gaps

- Changing project grouping on a follower isn't refused. The next check sets it back.

## Key files

Under `apps/web/src/components/sidebar/spaces/`: `spaceFollow.ts` (the state and the refusal), `spaceFollower.ts` (when to
read and what to apply), `spaceFollower.logic.ts` (reading the service). `adoptFollowedSpaces` in `sidebarSpacesStore.ts` and
`adoptGroupLinks` in `../nesting/groupNestingStore.ts` write the copy.

## Check a change

With two disposable profiles and a local service from `fork/mobile-sync/`, edit on one and follow on the other. Rename a
Space, put a group inside another, and see both arrive. On the follower, try to rename, hide and delete, make a temporary
Space, take the service offline, and stop following.
