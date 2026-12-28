---
title: "Proposed Spaces in chat"
description: "A box in a chat message that lists Space changes an agent suggests, with Apply and Undo."
---

# Proposed Spaces in chat

Code is marked `tkstang/space-proposals`.

**Why.** Spaces live in the app's own storage, so an agent can't change them. Thomas asked for a skill that arranges
threads, groups and Spaces with him, and chose a click on the Mac as its first version over a two-way sync
(2026-12-24, dec_ko2sgcpuu53d).

## Behavior

- A code block with the language `t3-spaces` shows as a box that lists each change in the app's own names for the
  projects, groups and threads. Nothing changes until **Apply**.
- **Undo** puts the Spaces back as they were. It is offered while they are exactly as Apply left them and until the
  app restarts. After any other change to a Space the box says so instead, because undoing would drop that change.
- All changes in a block apply, or none. The box says why when they can't: something isn't loaded, a name is taken,
  the Space is gone, or two changes name one Space.
- A block the app can't read, or one still being written, shows as plain code. So does any block on the phone.
- **Only an agent's own message gets a box.** A block in a pull request, a file or a message the user wrote stays
  code, so text from elsewhere can't offer the button.
- Afterwards it is an ordinary edit. With [Publish Spaces](mobile-spaces.md) or [editing on each Mac](edit-spaces.md)
  on, changes to permanent Spaces reach the phone and other Macs too.

## The format

```json
{
  "version": 1,
  "changes": [
    { "do": "create", "name": "This week", "temporary": true, "emoji": "⚡", "groups": ["<group id>"] },
    {
      "do": "edit",
      "space": "Personal",
      "name": "Home",
      "add": { "projects": ["<environmentId>:<projectId>"] },
      "remove": { "threads": ["<environmentId>:<threadId>"] }
    },
    { "do": "delete", "space": "Old" }
  ]
}
```

`create` takes `projects`, `groups` and `threads` directly. `space` is the exact name. Each Space can be named in
one change only. Unknown fields are
refused, so an older build never applies half of a newer format.

## What to preserve

- **Changes are edits, never a whole Space.** An agent often can't see the current Spaces, and an old message must
  not undo what was changed since.
- **The box shows names it looked up itself.** It never shows a name the message claims, since that could differ
  from what Apply does. Anything not loaded blocks the whole block for the same reason.
- **Temporary shows, permanent takes** ([space-dots.md](space-dots.md)): a new permanent Space takes its groups from
  the others, as one made from a group does. An edit only adds. A block cannot both add a group to a permanent Space
  and take it for a new permanent Space, in either order.

The `t3-organize` skill writes these blocks. Change its instructions together with the format.

## Not covered

The order of Spaces and of the groups in them. A Space has no group order of its own.
