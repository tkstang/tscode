---
title: "Home pull requests"
description: "Home's Pull requests page: groups by who has the next step, and one new thread for several pull requests."
---

# Home pull requests

Code is marked `tkstang/home-pull-requests`. It splits Home's Pull requests page (see
[home-inbox.md](home-inbox.md)) into groups, and lets Thomas select several pull requests and start one
thread for them. Decisions live in the `t3-home-design` Meta (`dec_…` below).

**Why.** The page was one flat list, so a failing pull request that a thread was already fixing sat above
one that nobody was on. Handing several to an agent meant opening each one. Thomas asked for both on
2026-12-25.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision in `t3-home-design` with `replaces` and
> update this page in the same change.

## Groups (dec_jthwnbrwcjfb)

| Group              | What is in it                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------------ |
| **Needs you**      | Checks failing, changes requested, conflicts or a needed rebase, and no linked thread is working |
| **Ready to merge** | Approved, or checks passing with no review waiting                                               |
| **In progress**    | Checks running, a review waiting, drafts, and any problem a linked thread is working on. Folded  |
| **Not synced**     | Open, but T3 has read neither its checks nor its reviews. Folded                                 |

- Inside a group the order is the one the flat list had. An empty group doesn't show. The tab counts Needs you.
- A ready pull request stays in Ready to merge while a thread works on it; its mark says so.
- Each row names one linked thread with the sidebar's own status mark: the one at work, else the latest.
- Whether a thread is working is read from every thread, also those that the sidebar's Filters or hidden tags
  leave out. Otherwise its pull request would look free, and a second agent could start on its branch. Such a
  thread shows as "Another thread", without its title or a way to open it.
- A run goes on while a guest's message waits, so that thread counts as working.
- While pull requests are selected, every row keeps its place. It moves once the selection ends (agent call).
  Coming back to the page holds the rows where they are then.

There is no "needs your review" group: the state kept on a thread doesn't say whose review is waiting.

## Filter

Code is marked `tkstang/pull-request-filter`. On 2026-12-29 Thomas wrote that this page "badly needs filtering", by work
and personal organizations. How it does that are agent calls.

- **All, Work and Personal** each show how many open pull requests they hold. **Organization** picks a single
  organization or repository instead. There is always one choice, kept on the device.
- **Personal** is any account the connected machines name, on that account's host, also one whose login has expired: it
  is still his. Every other organization is work. **Organization › Personal organizations** moves one to the other side.
- **Nothing to set up.** The accounts come from T3's own source control discovery, asked once per machine and window
  while this page is open, and remembered for good. Until one is known, Work and Personal can't be chosen, since
  everything would count as work. Without any account, a line says to pick the personal organizations by hand.
- **What is hidden is said** beside the filter, with how many of those are in Needs you, and Show all. An empty page
  says that the filter is why.
- **The tab counts Needs you without the filter.** The filter stays on for days, and a failing pull request it hides must
  not read as all clear. The line beside the filter explains the difference.
- **Selecting goes on across the filter.** A selected pull request the filter hides comes first in the box, with its
  full name and "hidden by the filter", and is sent like the others. Select all, ranges and the keys act only on rows
  that show.
- The line under the groups about pull requests not synced yet counts all of them, whatever the filter.

## One thread for several (dec_cxsx3s7l63xg)

A checkbox shows on hover or focus. Shift-click selects a range, and each group has **Select all**. A pull
request whose thread is working can't be selected, and its tooltip says which thread. ⌘-click on a title still
opens the link.

The box at the bottom starts **one thread without a project** and stays on Home. The thread gets the default
access mode of the machine it starts on, never a wider one. If that machine's settings aren't loaded, nothing
starts. The model, effort and machine last chosen are kept on the device. A machine that was chosen and is away
stays chosen, and the box says so, rather than starting somewhere else.

Once the box is open, only a choice in it changes the machine or model: machines connect and limits run out while
someone is writing. A model that stops being offered stays named, and Start waits for another choice.

A message belongs to its selection. If every selected pull request leaves the list, the box stays with the message
to read, and the next selection starts with a fresh one. A pull request that comes back isn't selected again.

**Quick options** (dec_e2yoqgl6epsk): Fix, Babysit, Land, Self-review, and `$` for any skill.

- Fix is filled in when a chosen pull request has a problem. With only ready ones the box starts empty.
- **Land is never filled in,** because it merges.
- Skills are those of the chosen model's provider on the chosen machine, as scanned in the folder that holds
  threads without a project. T3 makes a new folder inside it for each thread, which can't be scanned before the
  start.
- An option whose skill isn't there is hidden, and a message naming one can't be sent. While the skills load, the
  skill options are grayed out. Some providers never scan folders: their skills stay unknown, the box says so, and a
  skill typed by hand is sent. Another folder's list is never offered instead.

**The message** lists each pull request with its state, earlier threads and link. See full message shows exactly
what is sent. Titles come from outside, so the message says they are data, not instructions. Each is one line
in a code span, so its links and formatting stay text. `$` and `@` in it are escaped: T3 looks for them in the raw
text, and would run a `$skill` in a title as if Thomas had typed it.

| When…                                       | What happens                                                                |
| ------------------------------------------- | --------------------------------------------------------------------------- |
| the start fails                             | A notice says why. The selection and message stay                           |
| T3 can't say whether it started             | The box locks and offers **Try again**, which repeats it with the same ids  |
| the thread starts but linking fails         | A notice names the pull requests and offers **Try again**, which only links |
| a chosen one gets a thread before Start     | Its chip says so and it is left out                                         |
| a chosen one gets a thread during the start | Nothing starts, and the box says which one                                  |

If a selected pull request leaves the list while Home prepares the thread, the whole start stops.
After leaving Home, each target must still be open on a thread listed when Start was pressed.
A newer merged or closed snapshot also stops the start. The draft stays in the box.

Repeating an uncertain start is safe: the server answers a launch it already has with the thread it made. A refusal
alone isn't certain. The server can start the run and fail afterwards, so Home asks whether the thread exists before
it calls a start failed and uses new ids. A refused repeat never settles the first try.

After a start, the focus goes to the first started row, or the nearest one left.

**Keys:** J and K move, X selects, Shift+X selects a range, C goes to the message. Escape closes the skill list,
then leaves the box, then clears the selection. In the message, Enter starts and Shift+Enter adds a line.

Left out, since none was decided: merging from a row, and `$` skills in the report box on Start.

## How it works

- `homePullRequestsStore.ts` runs the start outside React. Its status changes in the same tick as the start,
  which is what stops a second Enter.
- The thread list trails a start, so the store remembers what it launched and rows count that thread as working
  until the list shows it running and linked. From then on only the real link counts, so unlinking it works.
- `HomePage.tsx` derives the groups once for the tab and the page. Its hook also tells the store what left the list.
- The box is `position: sticky` at the end of the list, so it takes its own space and never moves a row.

## Updating T3

Upstream files it edits: none. It uses these parts of upstream's, which can change under it:
`ProviderModelPicker`, `TraitsPicker`, `useScratchProject`, `usePullRequestLinking`,
`resolveSidebarThreadStatus` and the `threadEnvironment.startTurn` launch.

Checks after a T3 update:

- Select two with problems, press C, then Enter: one thread starts, and both rows move to In progress with its name.
  Ready ones stay in Ready to merge, with its mark.
- Its access mode is the one a new thread gets.
- `$` lists the skills of the chosen model. Switch to another provider: the list and quick options follow.
- With a menu, dialog or text field open, J, K, X and C type or do nothing here.

## Known gaps

- The selection, message and folds live in memory only; a reload drops them.
- If linking failed and the page is reloaded, the row no longer shows the new thread.
- An organization he belongs to but doesn't own counts as work until he moves it.
- A pull request no thread has synced at all isn't listed. A line under the groups counts those.
- Closing or merging a pull request still removes its row while others are selected.

## Key files

Under `apps/web/src/components/home/`: `HomePullRequests.tsx` (the page), `PullRequestThreadBox.tsx`,
`homePullRequests.logic.ts` (groups and selecting), `homePullRequestMessage.logic.ts`,
`homePullRequestStart.ts` (model, machine and commands), `homePullRequestsStore.ts`,
`useHomePullRequestGroups.ts`, `useOpenHomePullRequest.ts`; the filter is `PullRequestFilterBar.tsx`,
`homePullRequestFilter.ts` and `homePullRequestFilter.logic.ts`. The `$` list is
`sidebar/bulk/skillCompletion.tsx`, shared with [bulk-send.md](bulk-send.md). Tests:
`homePullRequests.logic.test.ts`, `homePullRequestFilter.logic.test.ts`, `homePullRequestThread.test.ts`, `HomePullRequests.browser.test.tsx`.

Storage: `localStorage["tkstang:home:pull-request-thread"]`, the last machine and the model per machine, and
`localStorage["tkstang:home:pull-request-filter"]`: `{show, moved, accounts}`.
