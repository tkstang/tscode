# Calm sidebar

Branch `tkstang/sidebar-calm-<nightly>`, cut from the combined `tkstang/custom-<nightly>` because
it draws on Spaces and sidebar-attention rows. Code is marked `tkstang/sidebar-calm`. It adds two
quieter ways to draw thread rows, status marks that can be clicked, and new
Mac Mini and Mac Studio drawings. Web and desktop only; the fork ships no mobile build. Decisions
live in the `t3-home-design` Meta.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                   | Why                                                                                                                    | Decision         |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------- |
| An icon-only button beside Search steps Normal, Calm, Zen. Its tooltip and accessible name give the state. Right-click, or Shift+F10, opens a menu to pick one.                                                                                                                                                                                                                                            | One click away without a label taking room in the header.                                                              | dec_t54qmsuoyknh |
| **Normal** draws the user's own stored row layout.                                                                                                                                                                                                                                                                                                                                                         | dec_lgtb2di6eahi ("Tidy, not Dense") still describes Normal. Thomas has since approved Calm and Zen as optional modes. | dec_lgtb2di6eahi |
| **Calm** gives each thread one line: project icon, title, machine icon, status mark. The project, machine name and pull requests stay in the row's hover card. The pin, the time and the Settle label are left out.                                                                                                                                                                                        | Fewer things per row.                                                                                                  | dec_t54qmsuoyknh |
| **Zen** is Calm with gray project icons. A row's icon regains its color while the row has the pointer or keyboard focus.                                                                                                                                                                                                                                                                                   | Color then means status only.                                                                                          | dec_t54qmsuoyknh |
| Machine names are T3's own choice: Settings → Appearance, row layout, Environment, Icon only. The first build had its own switch, which repeated it. Calm and Zen never show names.                                                                                                                                                                                                                        | One setting for one thing.                                                                                             | dec_tfjpz5y3nqpu |
| In a group, what the layout places on the right of a line stays on the right, in the same order: pull request, subagents, machine icon. T3 drops the project name and its spacer in groups, which left the machine icon alone on the left. Items placed on the left stay left: with Environment before Project name, the machine icon sits under the project icon in and out of groups, as Thomas prefers. | It looked lonely by itself.                                                                                            | dec_tfjpz5y3nqpu |
| An item the user's own layout hides stays hidden in every mode, Calm and Zen included.                                                                                                                                                                                                                                                                                                                     | Hiding it was a choice.                                                                                                | agent call       |
| Mac Mini is a small low box and Mac Studio a larger one, everywhere a machine icon shows.                                                                                                                                                                                                                                                                                                                  | They were hard to tell apart at 14px.                                                                                  | dec_zfpmndefob4p |
| Every open thread's row ends with its status mark. Normal keeps the label, now to the left of its icon. A read thread that is still open gets an empty green circle.                                                                                                                                                                                                                                       | Marks line up in one column in every mode.                                                                             | approved design  |
| Clicking a filled check marks the thread read. Clicking an empty circle marks it unread where the Mark unread menu item is allowed; elsewhere the circle is not a button. The question mark and the other statuses are not buttons.                                                                                                                                                                        | Answering from the question mark is a later feature.                                                                   | approved design  |
| Hover adds Snooze and Settle to the left of the mark, which stays where it is.                                                                                                                                                                                                                                                                                                                             | The mark must not move from under the pointer.                                                                         | approved design  |

Snoozed and Settled rows keep today's look and times, with no mark: those threads are set aside.
Calm adds the machine icon to them. In groups there, rows drop to one line.

## How it works

- `packages/client-runtime/src/threadRowCalm.ts` holds the pure part: reading the stored settings
  and `applySidebarCalm`, which turns the resolved layout into the one rows draw. `Sidebar.tsx`
  applies it right after `resolveSidebarRowLayout`. **Never save its result**: the layout editor in
  Settings → Appearance reads and writes the stored layout directly, so it always shows Normal.
- The settings live in `localStorage["t3code:custom:sidebar-calm:v1"]`, per device. They have their
  own key because older fork builds drop fields they do not know when they write the Spaces key.
- `calmMode` reaches rows as a prop beside the layout, for what a layout cannot say: a status
  without its label, gray icons and a one-line draft.
- The mark sits outside the slot that hover swaps, and stops `pointerdown`, which would start a drag.
  A click with ⌘, Ctrl or Shift passes through to select the row.
- Marking read sends the same time as the toggle-unread shortcut in `useThreadLifecycle.tsx`.

## Known gaps

- Group headings keep their pull request count, and project folder headings keep their colored icon.
- Search results look the same in every mode.
- On a thread that just woke from snooze, hover shows two alarm icons: the mark, and upstream's
  Snooze button, which turns into an alarm there.

## Base and upgrade

Rebase onto each nightly's combined branch, after Spaces and sidebar-attention. Upstream files this
branch edits: `SidebarThreadRow.tsx` (the status slot in both row shapes, the likeliest conflict),
`SidebarDraftBlock.tsx`, `Sidebar.tsx`, `SidebarThreadHeader.tsx`, `EnvironmentMachineIcon.tsx`,
`settingsSearch.ts`, and one export line in `packages/client-runtime/package.json`.

Upgrade checks in the combined app:

- Stepping through the modes and back leaves the row layout in Settings → Appearance unchanged.
- Hovering a row keeps its mark in place, and pressing on the mark never starts a drag.
- A draft row is as tall as the thread rows in Calm.

## Ports

None yet.
