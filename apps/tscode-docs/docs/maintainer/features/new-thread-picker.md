---
title: "New-thread picker"
description: "Choosing a new thread's group first, and seeing which Spaces it will list in."
---

# New-thread picker

A new thread's composer picks its thread group first, says which Spaces the thread will list in,
and starts its project picker in the held Space.

On 2026-12-14 Thomas noticed that a thread they had just made showed in every Space, when they
expected it in the Space they were in, or in Unspaced. They wanted to choose where a new thread
goes before sending it. The group comes first because Thomas saw that a group can already be in
one Space or several, so choosing it settles where the thread lands.

It builds on Spaces ([spaces.md](spaces.md)). Edits in upstream files are marked
`custom: … (tkstang/new-thread-picker)`. Decisions live in the `tscode` Meta.

> **Before changing anything here:** if a change would reverse or weaken a decision below,
> stop and ask Thomas. When they agree, record the new decision in the `tscode` Meta and
> update this page in the same change.

On the Mac, nothing new is stored. The group is upstream's draft `group` (the same field "New thread in
group" sets), which the thread launch carries and a machine with Thread groups off ignores.
Adding a project to a Space uses the Spaces store's own `toggleMember`.

## On the phone

With a permanent Space selected, New chat opens the project picker even if a different project
was remembered. A new request id keeps that choice separate from an already open draft. Changing
a draft's project keeps its current project in the list. All Spaces keeps the usual shortcuts.
Incoming shares keep their own project picker and voice can still start a draft directly.

`NewTaskSpaces.tsx` uses the shared picker rules in `packages/tscode-shared/src/mobileSpaces/newThreadPicker.logic.ts`.
Resolve each checkout against the [published project grouping](mobile-spaces.md), including when
a single phone folder spans several published projects. Use the phone list's membership predicates
for **Lands in**. If another Space claims the chosen group, explain the mismatch even when the held
Space already contains the project.

**Add this thread** records the chosen Space on the draft. **Remove this thread** cancels that choice.
Preview it in **Lands in** and on unsent rows, and carry it through the outbox and into a draft
restored after rejection. Discarding a draft leaves shared Spaces untouched.

After the server confirms creation, use the new thread’s actual id for one `spaceSync.setMembership`
call per chosen Space. If the change fails, point to **Add to Space** for manual recovery. Never
queue that edit for a later retry. Adding the project still takes effect on tap. Both use the write token.

## Updating T3

Upstream files it edits, where a nightly can conflict:

- `apps/web/src/components/BranchToolbar.tsx`: one import and one line at the start of the
  composer context strip.
- `apps/web/src/components/chat/DraftHeroHeadline.tsx`: imports, the "Lands in" line under
  the headline, and in the project picker the scope hook, a scope filter after the search
  filter, `initialSelectedIndex` read from the filtered list (identical upstream with no
  search), and the scope toggle under the search field.
- `apps/web/src/components/chat/DraftHeroHeadline.browser.test.tsx`: two appended cases.

Checks after a T3 update:

- With Labs → Thread groups on, a new thread's composer strip starts with a Group control
  ("No group" or the group's name). Off, the control is gone.
- Under the headline, "Lands in: …" names the Spaces the thread would list in, and changes
  as the group or project changes. With no Spaces at all, the line is hidden.
- Hold a Space with projects, open a new thread's project picker: it lists that Space's
  projects (and the draft's own). Show all projects lists the rest without closing the
  picker; reopening starts scoped again.
- Hold a Space the thread would miss: "Not in _Space_." with **Add _project_ to _Space_**.
  Clicking it adds the project; the hint goes and "Lands in" names the Space.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                   | Why                                                                                                                                                                                                       | Decision         |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| The Group control comes first in the new thread's composer strip, before the machine and workspace controls: "No group", then every group of a loaded, unarchived thread by name. It shows only for a draft whose machine has Thread groups on. Choosing one sets the draft's group in place, so the workspace and model chosen so far stay.                               | Thomas chose group-first: the group, not only the project, decides which Space a thread lands in.                                                                                                         | dec_225eskqwtmzg |
| "Lands in: _Space_, _Space_" lists the Spaces whose own view would list the thread, in Space order, by the sidebar's membership rules (a project, group or single-thread member; Unspaced only when none is claimed). With no Space listing it, and no Unspaced Space, it reads "Lands in: Unspaced". The group counts only while Thread groups is on, as the launch does. | Thomas wants to see where a new thread ends up before sending it.                                                                                                                                         | dec_225eskqwtmzg |
| While a real Space is held (not All, Unspaced or Automations), the project picker starts with that Space's loaded projects plus the draft's own. A row under the search switches to all projects and back; closing the picker resets it. A Space with no loaded project (groups only) lists every project.                                                                 | Starting in the held Space matches what Thomas is working on, with one obvious way out.                                                                                                                   | dec_225eskqwtmzg |
| When the thread would not list in the held Space, a hint offers **Add _project_ to _Space_** and, since single threads can join a Space, **Add this thread**, which lists only this thread there. Nothing else changes the held Space or the group.                                                                                                                        | Only an explicit, visible membership edit; the held Space never changes silently. **Add this thread** places one vault thread without pulling the whole vault project, personal and work, into the Space. | dec_eabhksajm25s |
| Opening the new thread while a Space that leaves it out is held lists it as a plain open row below Needs you, as any open thread ([spaces.md](spaces.md)). Unspaced never does this.                                                                                                                                                                                       | The "Lands in" line already says where it really belongs.                                                                                                                                                 | dec_hsafuxrflhxm |

Single threads in a Space (`tkstang/space-threads`, see `spaces.md`): the draft's thread id is the
sent thread's, so "Lands in" counts a Space that lists the draft directly, and an **Add to Space**
menu on the "Lands in" line checks the Spaces that list it. Thomas asked for the group-first part
first, and single threads as their own piece of work after it (dec_225eskqwtmzg).

A temporary Space (`apps/tscode-docs/docs/maintainer/features/space-dots.md`) is never named in "Lands in": it only shows the
thread. While one is held and lists the thread, the "Not in" hint stays away as for any Space.

## Known gaps

- The group list has only groups with a loaded, unarchived thread, and a new group can't be made here.
- On the Mac, when the held Space already has the project, but another Space took the thread's group, the thread
  won't list there and no "Not in" hint says so. "Lands in" is still right.

## Key files

Shared with the phone, in `packages/tscode-shared/src/mobileSpaces/`:

- `newThreadPicker.logic.ts`: where a thread lands, the held-Space hint and the picker's Space scope.

The others are under `apps/web/src/components/`:

- `chat/newThreadPicker/NewThreadSpaces.tsx`: the Group control, the "Lands in" line with its
  hint, and the picker's scope toggle.
- `chat/newThreadPicker/useHeldSpacePickerScope.ts`: the held Space and the Show all state.
- `sidebar/spaces/sidebarSpaces.logic.ts`: `resolveSpaceRowMembership`, shared with the Spaces'
  needs-input counts so both read membership the same way.

## Constraints shared with the rest of the fork

- English-only strings; the translation catalogs stay untouched. (dec_a5lwoosesmiv)
- The held Space stays device-local. The Mac edits its Spaces store and the phone edits the shared copy.
