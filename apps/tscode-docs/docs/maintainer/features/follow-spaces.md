---
title: "Follow another Mac"
description: "How a second desktop shows the Spaces one Mac publishes, and why it can't edit them."
---

# Follow another Mac

One Mac [publishes its Spaces](mobile-spaces.md) for the phone. A second Mac can follow the same copy, so both
sidebars list the same things (dec_v5m4yw3mg724). A follower refuses edits to what it copies. To change them on
both, [edit on each Mac](edit-spaces.md) instead.

## What it copies

| Follows the publisher                                                 | Stays this Mac's own                             |
| --------------------------------------------------------------------- | ------------------------------------------------ |
| Permanent Spaces, with their members, order, colors and icons         | Temporary Spaces                                 |
| Hidden projects, threads and rules                                    | The open Space, narrowing and swipe              |
| The Automations Space switch                                          | Filters, dot settings and machine names          |
| Project grouping                                                      | Nested threads and the other **Custom T3** pages |
| [Groups inside groups](group-nesting.md) and [superpins](superpin.md) |                                                  |

It reads on load, when the window gets focus, after sleep or reconnecting, and every minute while the window is visible.

## What to preserve

- **A Mac publishes, follows or [edits](edit-spaces.md), never two of them.** All use the publisher's Web Lock and its
  encrypted profile, so one Mac can never read back and overwrite its own copy.
- **Nothing unless all three documents can be read.** A 404 for group links or superpins leaves the local copy
  alone. The documents are published one after the other, so one can be a refresh ahead. An older service answers without CORS headers,
  which reads as unreachable: update the service before following.
- **One window at a time.** A refresh holds a Web Lock and applies its answer only if storage still has the id written when
  following started, so a slow window can't bring back an older copy or undo a stop.
- **Edits are refused in the store, not in each menu.** `sidebarSpacesStore.ts` compares what an edit would change
  and drops it with a notice. An adopted copy goes through `setState`, which skips that check. An action that shows its own
  success notice, or changes something first, calls `refuseFollowedEdit` itself.
- A new temporary Space may not give an older Space its first color here, as it does elsewhere. That would be a refused edit.
- Stopping keeps the last copy. Starting replaces this Mac's own permanent Spaces, and the settings page says so.

## Known gaps

- Changing project grouping on a follower isn't refused. The next check sets it back.
- Threads nested by hand stay on the Mac where they were nested.

## Key files

Under `apps/web/src/components/sidebar/spaces/`: `spaceFollow.ts` (the state and the refusal), `spaceFollower.ts` (when to
read and what to apply), `spaceFollower.logic.ts` (reading the service). `adoptFollowedSpaces` in `sidebarSpacesStore.ts` and
`adoptGroupLinks` in `../nesting/groupNestingStore.ts` write the copy.

## Check a change

With two disposable profiles and a local service from `fork/mobile-sync/`, publish from one and follow from the other. Rename a
Space, put a group inside another, and see both arrive. On the follower, try to rename, hide and delete, make a temporary
Space, take the service offline, and stop following.
