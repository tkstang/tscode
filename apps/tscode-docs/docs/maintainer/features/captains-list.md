---
title: "Captains"
description: "The hat in the footer that lists coordinating threads, with their crews and reports."
---

# Captains

It builds on Spaces, space dots, sidebar calm, sidebar answer and Home’s report reader. Edits in upstream
files are marked `custom: … (tkstang/captains-list)`, and those for crews `(tkstang/captain-team)`. A hat in the sidebar's footer lists the
threads that coordinate other threads. The phone lists them under **More**. Decisions live in the `t3-home-design`
Meta.

**Why.** Thomas runs a captain thread that coordinates others, expects to have more of them and wanted
one place for them. The old list had none: a captain was a row among the others in its Space. Thomas
first asked to explore a dedicated Space for captains (2026-12-22), then preferred a sidebar view
opened from the footer like Home (dec_uiz2cztxn3hv). After trying both in the mockup, they found the
hat sufficient and dropped the Space (2026-12-23, dec_j6h7p3nvhi7g, which replaced
dec_fxlgnlow7v3j). Thomas revisited the decision about a strip of captains in every Space on December 30, 2026. The ordinary list now has the choice below.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

Switchboard lists captains even with no mates (dec_qzamhjxvpxaq). A title starting with `[Capt]` or `[Captain]`, in any letter case, also counts. A [thread icon](thread-icons.md) replaces the hat on the tile and in the Captains view. Without one, in ordinary rows a hat replaces the No project icon, including a custom one. For a real project the hat sits beside the name. The separate Captains view still opens from the hat (dec_uiz2cztxn3hv). There is no Captains Space.

### Tiles in the ordinary list

The web list starts with **Captains, Superpinned, Needs you, Pinned**. This replaces the part of dec_j6h7p3nvhi7g that left captains in their usual places. Tiles show pictures with optional names.

- A captain has one tile, even while pinned, grouped, working or waiting. A superpin keeps its extra row in [Superpinned](superpin.md). Snooze and settle use the usual shelves. Threads nested under a captain follow their own status and group, with the first mate exception below.
- In the main window, the first mate and its branch leave the ordinary list in every Space while the captain can show in any Space (Thomas, December 30, 2026). Use the crew’s nearest mate. Ignore Space and project scope when checking the captain, but respect Filters, machine selection, snooze and settlement. The open thread still lists. The branch's questions and approvals and the first mate's own unseen failure count on the tile and the hat. Its unread replies don't: it answers after each check-in, and the green dot means the captain's own reply. A helper's failure is the first mate's to handle. Search and Captains still find the first mate. The explicit **Hide captains’ mates** switch retains its wider scope.
- **Show captains** defaults to **Only in their Space**. The captain with `rest` always shows first. **In every Space** brings all the others too, in name order. This applies to narrowed lists, temporary Spaces, Unspaced, Automations and fixed Space windows. Filters and machine selection still apply. Search and the other views keep their lists.
- A guest tile replaces the same thread in a widened shelf or visitor slot. Keep it out of membership, folder counts, Space dots and totals. Leave the empty state below guest tiles. A held drop adds to the crew without changing Spaces. Tiles have no reorder slots.
- With project folders on (Thomas, dec_rxdilvjsrmhj in `captains`), **Captains, Superpinned, Pinned** come before the folders so folding a project never hides its captain or the crew’s requests.
- The [four snooze actions](snooze-all.md) cover the crew across Spaces. Include the captain only for the two needs actions. A held request stays out of the report as well as the hat and tile counts.
- A [Space snooze](snooze-space.md) leaves guest tiles in place. Count each captain and mate from the open Space, using their real memberships. A borrowed tile gives neither the captain nor its crew another membership.
- **Names under captains** starts on in Settings → TS Code → Captains. A tile keeps the name in its hover card and accessible label either way. A number counts the captain and its waiting crew once each. Both the tile and the footer hat use the original requests for color, amber for approvals alone and indigo otherwise. The hat counts waiting captains, even when a captain speaks for hidden mates. It takes precedence over the green unread dot. A blue ring tracks the captain’s own work.
- Arrow keys follow reading order. Selection, jump keys and reveal follow the same thread order. The grid itself is one measured item to the drag system, regardless of its width.

### Settings → TS Code → Captains

Thomas asked for one place to manage captains (dec_iwg6xcjh2agr in `captains`). Settings uses tile order across every Space and machine, before sidebar filters. Include snoozed captains. Keep Switchboard’s entries even without an open thread, but leave those rows dimmed and read-only. After a machine’s shell goes live, look up missing captains and first mates in their thread families before checking the unfiltered archive. A departed copy counts only when Switchboard still names it. Its crew stays with the old key. A title alone counts only on an open thread.

Keep the old `sidebar-captains` search anchor and the Sidebar redirect. Use the existing crew reader, menu actions and [icon dialog](thread-icons.md) so Settings shares optimistic changes, failures and Undo with the tiles. The choices under **How they show** are per device. The source line links to Home and never prints reader credentials.

Show the Spaces that list each captain, including Unspaced, temporary Spaces and membership through a project or group. Unspaced is computed and stays out of the menu. Use the sidebar’s membership rules. **Add to Space** edits only individual thread membership through the row menu’s actions, with the same read-only restrictions. Show **No Space** when none list it. For `rest`, explain that it shows everywhere and omit the Space menu.

### Captains view

- **The hat** sits after [Automations](automations-page.md), before the [Metas](metas-view.md) button, unless you [arranged the icons](sidebar-icons.md), and says how many captains need you and how many need approval. Its
  mark is indigo when one has a question or is Blocked on a reply, amber when approvals are all that
  wait. It is hidden while no thread is a captain, unless the Captains view is open, and always in a Space window.
- **A click swaps the list for Captains.** A second click, "‹ Captains" in the Space drop-down's
  place, or Escape with the focus in the sidebar brings the list back where it was scrolled. Picking
  a Space or changing the project filter opens that list instead. No dot reads as open meanwhile.
  The view is never stored, so a reload shows the list.
- **It lists captains of every Space and machine**, those waiting on the user first, then the latest
  activity. Settled and archived ones, those the Filters hide, and machines unticked in the
  environment filter are left out. Snoozed ones are listed, but their questions don't count.
- **Each captain** has its own icon or a hat in its Space’s color, its title without that mark, its machine, its
  status mark and a count of its mates. Without a crew it shows the first line or two of its latest finished reply instead. The title opens the thread. The mark answers in place or marks read, as in the list.
- **Expanding one** shows when its latest report is from and lists the threads that report links to, as
  one-line rows, unless the captain has a [crew](#crews): those that wait on the user first, then in the report's order. The rows' marks and
  that order are live, but which threads list changes only with a new report, so its time shows. The first captain
  starts expanded. A reply without links says "No threads in the latest report". Nothing else is used
  to guess which threads belong to a captain without a crew.
- **The status line with the totals of every Space hides in this view,** where it read as a wrong count
  of the list below it. Thomas found both confusing and chose these changes on 2026-12-24
  (dec_eitxcqyrscqi in `tscode`).
- **Keep it small.** T3 is working on its own coordinator, so Captains gets small, reversible changes only
  (dec_tj3hjob67ubh in `tscode`). Its rule against any state about who works for whom gave way to crews, which
  Switchboard keeps.

Agent calls, not decided by Thomas: a captain's link to itself is left out; a linked thread that is
archived or not loaded shows as a plain link; these rows have no Rename, drag or multi-select, as
search results don't; a temporary Space never colors a hat.

## Crews

The code and Switchboard's address say _team_. Thomas found **crew** the better word (dec_r25kd7ndxqyp).

A captain can have a crew of **mates**, one of them its **first mate** (dec_qnm3ri2c6tvm, dec_3wdiudckchjh,
dec_fhdwssh2lnvk). Thomas wanted a link that is not nesting: a mate keeps its group, pin, Space and nested threads.
Switchboard keeps the crews beside the [open questions](needs-you-panel.md), so agents, the
Macs and the phone read one copy. A crew gives no permission to act.

- **A thread is in one crew at most.** Threads nested under a mate are in the crew with it (dec_jxzwxuc3a2rk), at any depth, by the
  [parent the list uses](thread-nesting.md), and the nearest mate wins. The way up ends at a captain, which can't join a crew.
- **Organize → Promote to captain** takes a thread out of its crew. **Demote captain** dissolves the crew. Undo restores membership, the first mate and `rest`. Before undoing any crew change, check the whole batch against the current assignments. If anyone has reassigned a thread or a role, leave the crew alone. A title alone has no removal action. If both marks apply, the title still counts after removal.
- **Organize → Add to a captain's crew** lists the open captains, also for a selection. **Leave …'s crew**, **Promote to first mate** and **Demote first mate** are beside it.
- **Look after threads without a captain** (dec_d4rccjxuwzqf) gives one captain every other open thread, under the highest open one above it. A settled, archived or unknown starter holds none back, or nobody would have the thread. It skips captains, all named mates, scheduled threads and other [automations](sidebar-attention.md), settled, snoozed and archived threads. Captains counts these as “others”. Their questions show in the panel, but they always keep their own rows and needs when mates are hidden.
- **Holding a drag over a captain's tile adds to its crew** and no longer nests, also for a selection and for pinned threads, with
  Undo. A tile has no place for nested rows, so **Nest under…** excludes it as both parent and child. Existing nests keep **Detach**. Edge scrolling reaches tiles from Working, Needs you and sorted lists. A hold starts after scrolling stops.
- **A change shows at once.** If Switchboard doesn't take it, the old crew comes back and a toast says so.
- **In the Captains view** the mate count unfolds to First mate, Needs you, From the first mate, Working, Automations and Quiet. Automations starts open and Quiet folded. Each choice is local to the device and scoped to the captain.
  Every crew heading folds independently (dec_arc3iqs3crlx). Shift-click the captain’s summary to fold or open all six with it. A regular click
  keeps each section’s choice (dec_4p25x3qgoflo in `tscode`). While the view stays open, this applies to finding details too.
  A mate has one row, in the first section that fits. A nested thread that waits on the user shows by name under its mate.
- **From the first mate** lists new and changed findings before unchanged ones, using the first mate’s judgement. A thread in Needs you keeps its findings there instead. A click unfolds evidence, what was done, the next step and the finding’s own age. The report line gives the age of the last report and counts visible new findings only. Without a report both disappear.
- **Automations** shows only tasks the captain or its current first mate created (Thomas, dec_4dyen3zaavew). Other mates' own loops stay out, even for the captain with `rest`. Group by destination after assigning the creator. Attach the line to an existing crew or report row first. Only remaining destinations go under Automations, ahead of Quiet. The count includes every schedule in that section, even those without a thread.
- **The captain's own thread asks the whole crew's questions** in the [panel](needs-you-panel.md), open.
- **Hide captains' mates**, off by default and per device, is in the Filters menu, the Inbox's filters and Settings › TS Code ›
  Captains. Mates and what is under them leave the lists and counts, even when they wait on the user. Their requests count on the captain’s tile. The captain’s ordinary row elsewhere carries the most urgent kind and the number of waiting threads, its own wait included. A card or approval of its own stays a request. It is the one filter that hides a waiting thread
  ([sidebar-attention.md](sidebar-attention.md)), so a mate stays listed when its captain isn't loaded or is settled, archived,
  snoozed, filtered out, or on a machine that the list, the Inbox or the hat leaves out. The open thread always lists, and search finds every mate.
- **When Switchboard stops answering,** the last crews stay on this device across reloads, with their time in the Captains view. Until an address has listed its
  crews once, none of this shows and everything works as without crews.

Agent calls, not decided by Thomas: hiding ignores Spaces and the project filter, so a mate also leaves a Space that its captain isn't in, whose
dot and the hat then show the need. Pinned mates and superpins leave too. A Space’s own window has no hat, so it ignores this switch and hides only the first mate and its branch when the captain has a tile in that window.
The Automations Space lists mates. Home and voice ignore the switch. Settled and unloaded mates otherwise count as Quiet. A crew's questions
follow the listed ones, the quickest first.

## How it works

- `captainTeams.ts` in `needsYou/` reads `GET <endpoint>/reader/captains` with the address and token of the open questions, at most every 15 seconds while a window
  shows. A validated snapshot keeps only this address’s list and time in local storage, never the token. Changing addresses drops it. Its own changes lie over the last list until each is answered. A read from before a change is read again.
- A report can update just some threads. Read each item’s own time and change. Reject a broken item on its own. Match by scoped thread key and show findings only for loaded threads still on the crew that are neither settled nor archived. A nested thread keeps its findings with its live needs under its mate.
- Only `rest` goes to Switchboard. Moving it posts off then on in one turn of the queue, and restores the old captain on failure. Both the panel and the list use the sidebar's automation rules and wake clock. Only that captain's own chat sorts every thread for it.
- For `rest`, an absent key lets a helper follow its parent, including a delegated task the sidebar shows there. An explicit `false` keeps a thread and its helpers out, even under an open grandparent. Record it for archived threads and moved copies too. An independently listed open thread can still join on its own.
- Captains shares the live feeds with [Automations](automations-page.md). Match `createdFrom` by scoped key, defaulting its machine to the task host. Older tasks without it stay out. A captain moved to another machine loses its tasks here because they know its old key. Set up can also find a captain by destination, so its filter can include more tasks.
- A new-thread task can still carry the last run’s thread ID. Count it with unavailable destinations. While an enabled host is offline, only Captains counts the last answer in memory. Never offer edits against that snapshot.
- The row’s own need and schedule belong inside its clickable surface and describe its accessible label. Keep nested threads and expandable findings outside so their clicks don’t open the parent.
- `teamPlaces` decides whose crew a thread counts with, for the lists and the panel alike. `hiddenMates` and `countOnCaptains` must see the same
  threads: whatever the first leaves out, the second has to put on a captain, or a request goes missing.
- The sidebar marks the captain's shell with `mateNeeds`. Its row reads its own live shell, so `SidebarThreadRow.tsx` puts them on again.
- `sidebarViewStore.ts` holds the active view and where the lists were scrolled. The hat, the
  Space bar and `Sidebar.tsx` read it separately. The footer gets the hat as an element made from
  two counts, so it renders again only when a count changes.
- Captains and their waits come from the sidebar's own sections across every Space
  (`partitionEverySpace`), so the hat agrees with Needs you and adds no subscriptions.
- `mobileSpaces/latestThreadReply.ts` in `@tscode/shared` holds the request shared with Start. It runs only while
  a reader is on screen: once per captain, and again when that captain's latest run changes.
- Escape goes through `shortcuts/dispatcher.ts`, which hears it before the open chat. With a
  listener of its own, Escape stopped the open thread's run instead of leaving the view.
- The jump and next/previous thread keys do nothing in the Captains view: the rows they follow are covered.
- Opening a row here counts as having seen it in the sidebar. Without that, going back would scroll
  to the thread, or widen the project filter to show it.

## Known gaps

- Undo of a crew change checks the last crews read, up to 15 seconds old. A change made on another device within that time can still be taken back. Closing this needs a conditional change in Switchboard. It was left out because nobody has hit it.
- The Automations Space lists automation mates while they are hidden elsewhere, but its dot and the Inbox don't count them there: their captain does.
- A thread started under a mate lists until its launch link is read.
- A drop from a superpin's own card, in the Inbox or among Metas can't add to a crew. The menu can.
- On the phone, open a linked thread to answer it. Its status in the report is read-only.
- While voice mode runs, Escape ends the voice session instead of closing Captains
  ([one-build.md](one-build.md)).

## Updating T3

Upstream files it edits: `Sidebar.tsx`,
`SidebarChrome.tsx` (the footer's hat), `threadActionMenu.logic.ts`, `AppRoot.tsx`, `models.ts` in client-runtime and `SidebarThreadRow.tsx` (the read toggle moved to
`calm/rowRead.ts`, which captains share).

What usually conflicts on a nightly upgrade:

- Keep the optional captain predicate in `threadList.ts` local to the web list. The phone and the all-Space partition used for totals must see the original statuses. Use the current Switchboard snapshot and title marks on the first draw. Apply the same rule to rows admitted from other Spaces.
- In `Sidebar.tsx`, keep both the tile keys in keyboard order and the single marker before Superpinned and Needs you. Keep the marker out of drop bounds in `Sidebar.logic.ts` and the projected order in `Sidebar.drag.ts` in sync. Hit-test the actual tile for crew drops. Keep the row’s own menu, reveal ref and hover card in `SidebarThreadRow.tsx`.
- `captainAttention` counts from the list with hidden mates included. Read the captain’s own wait from the original shell because `mateNeeds` may already speak for those same mates.

Checks after a T3 update:

- Promote and demote a waiting thread. Check its tile, the global count and the count under [Needs you](needs-input.md). With names off, focus a tile and drag a thread onto it.

- At the narrowest sidebar, every footer button shows whole, also beside an update. The hat narrows
  the row's buttons for that. Undo with an update beside it still has no room
  there, as before the hat; its shortcut works.
- Run `captainTeam.browser.test.tsx`. Never test changes against the real Switchboard: it holds real crews.
- Scroll the list, open Captains, open a linked thread, go back: the list is where it was.

## Ports

- On iPhone, **More › Captains** shows the captains’ latest replies. Tap a preview to expand it and a title to open its chat.
  The phone uses the Inbox’s live waits and reads reports only while the list is visible and the app is in front.
  Both lists use `mobileSpaces/captainReport.ts` for the preview, links and order.
- The new pin sections follow later on the phone. The phone still uses titles alone and doesn't show crews yet. The rules it needs are in `mobileSpaces/captainTeams.logic.ts`.

- **6800** (2026-12-25), `SidebarChrome.tsx`: upstream lets footer buttons shrink when the row is tight. The hat and the voice button do the same, and the widths set by hand are gone.
