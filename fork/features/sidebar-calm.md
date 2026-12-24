# Calm sidebar

Branch `tkstang/sidebar-calm-<nightly>`, cut from the combined `tkstang/custom-<nightly>` because
it draws on Spaces and sidebar-attention rows. Code is marked `tkstang/sidebar-calm`. It adds two
quieter ways to draw thread rows, status marks that can be clicked, and new
Mac Mini and Mac Studio drawings. Web and desktop only; the fork ships no mobile build. Decisions
live in the `t3-home-design` Meta.

**Why.** Thread rows felt noisy to Thomas, with GitHub icons for example, so they asked for a zen or
calm mode to switch on and off quickly (2026-12-22). A finished thread they had read and kept open
on purpose also looked like one that needed something.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                    | Why                                                                                                                                                                                                        | Decision                                                        |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| An icon-only button beside Search steps Normal, Calm, Zen: an outlined crescent, a filled one, a yin-yang. Its tooltip and accessible name give the state. Right-click, or Shift+F10, opens a menu to pick one. The choice is also in Settings → Custom T3 → Sidebar.                                       | Thomas wanted to switch quickly, and found the words "calm" and "super calm" a waste of space.                                                                                                             | dec_t54qmsuoyknh                                                |
| **Normal** draws the user's own stored row layout.                                                                                                                                                                                                                                                          | Thomas's rows already had two lines, so a two-line calm step added little and was dropped. dec_lgtb2di6eahi of the `custom-t3` Meta ("Tidy, not Dense") still describes Normal; Calm and Zen are optional. | dec_awot5iljvfkq                                                |
| **Calm** gives each thread one line: project icon in color, title, machine icon, status mark. The project, machine name and pull requests stay in the row's hover card. The pin, the time and the Settle label are left out.                                                                                | One line looked cleanest to Thomas.                                                                                                                                                                        | dec_awot5iljvfkq; leaving out the pin and time is an agent call |
| **Zen**, first called Super calm, is Calm with gray project icons. A row's icon regains its color while the row has the pointer or keyboard focus.                                                                                                                                                          | Thomas liked how calm gray icons feel but wasn't sure they wanted to lose the color, so it is its own step.                                                                                                | dec_awot5iljvfkq, dec_t54qmsuoyknh                              |
| Machine names are T3's own choice: Settings → Appearance, row layout, Environment, Icon only. Calm and Zen never show names.                                                                                                                                                                                | With icons that tell the machines apart, Thomas doesn't need the names. The first build had its own Show machine names switch; Thomas noticed T3 already had one.                                          | Thomas, 2026-12-23                                              |
| The machine icon belongs on the left of the second line, before the project name, and pull requests on the right. This is a layout the user sets (drag **Environment** before **Project name**), not something the fork forces.                                                                             | It then lines up under the project icon, in and out of groups.                                                                                                                                             | dec_bov727hmkh22                                                |
| Group headings show no pull request count, in any mode.                                                                                                                                                                                                                                                     | It was noise.                                                                                                                                                                                              | dec_wmrp3fb5rna7                                                |
| In a group, what the layout places on the right of a line stays on the right, in the same order. T3 drops the project name and its spacer in groups, which moved everything to the left. Items placed on the left stay left.                                                                                | The row should follow the user's layout in groups too.                                                                                                                                                     | Thomas, 2026-12-23                                              |
| An item the user's own layout hides stays hidden in every mode, Calm and Zen included.                                                                                                                                                                                                                      | Hiding it was a choice.                                                                                                                                                                                    | agent call                                                      |
| Mac Mini is a small low box and Mac Studio a larger one, everywhere a machine icon shows. T3 calls these kinds Mini PC and Workstation. Each machine's kind is picked once, in Settings → Connections; Thomas's server uses Cloud VM.                                                                       | An icon should look as big as its machine: stacked boxes or a tower made the smallest machine look the beefiest.                                                                                           | dec_zfpmndefob4p                                                |
| A finished thread that is unread ends with a filled check, and a read thread that is still open with an empty green circle.                                                                                                                                                                                 | Thomas leaves threads unsettled to come back to them, and could not tell those from threads that need something.                                                                                           | dec_wudxfty4zxue                                                |
| Every open thread's row ends with its status mark. Normal keeps the label, now to the left of its icon.                                                                                                                                                                                                     | Marks line up in one column in every mode.                                                                                                                                                                 | agent call                                                      |
| Clicking a filled check marks the thread read. Clicking an empty circle marks it unread where the Mark unread menu item is allowed; elsewhere the circle is not a button. The mark of a waiting thread answers it or opens it ([sidebar-answer.md](sidebar-answer.md)). The other statuses are not buttons. | The mark is where the state shows, so it is where it changes.                                                                                                                                              | agent call                                                      |
| Hover adds Snooze and Settle to the left of the mark, which stays where it is.                                                                                                                                                                                                                              | The mark must not move from under the pointer.                                                                                                                                                             | agent call                                                      |

**Where the machine icon went, all on 2026-12-23.** Without its name it looked lonely on the left of
a grouped row, so Thomas asked for the right (dec_tfjpz5y3nqpu, now replaced). There it crowded that
side and left the line empty on the left. The agent moved pull requests to the left instead, which
was not what Thomas meant and was reverted the same day. Don't move pull requests left again.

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

- Project folder headings keep their colored icon in Zen.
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
