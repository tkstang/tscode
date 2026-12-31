---
title: "Metas in the sidebar"
description: "A sidebar view of the threads that lead, help or were started by a Meta, by Meta or in their groups."
---

# Metas in the sidebar

Edits in upstream files are marked `custom: … (tkstang/metas-view)`. Decisions are in the `tscode` Meta.

**Why.** Metas keep the records of longer work, and most are led by a T3 thread. With dozens open, those
threads were scattered over groups and Spaces. On 2026-12-27 Thomas asked for a view like Captains with only the
threads that belong to Metas (dec_l5grmzqer3hc), tried a clickable sketch and approved building it
(dec_qt2u2htjjv77).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When he agrees, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

- [Bulk snooze](snooze-all.md) follows the Meta and its descendants across all Spaces. Reach it from a lead, a Meta heading or a gray row without a loaded lead.
- **The Metas button** sits after the captain's hat once Metas is connected in Settings. Its dot counts
  threads of Metas that need the user in any Space, as the hat's does for captains.
- **A thread belongs to a Meta** when it leads it, contributes to it, or was started by one that does, also
  through other threads. A started thread that has a Meta of its own belongs to that one only.
- **Three arrangements** (dec_7w2tsxgjrydo): **Metas** is the pure tree of Metas. **By Meta** is the thread list
  with Metas in place of groups. **By group** is the thread list with the user's own groups. All three hold only
  these threads.
- **Metas** lists areas, projects, missions and portfolios. A Meta with an open parent lists under it, and
  only the others make up the sections (dec_6bjwzlr6cwb2). Those with something waiting come first, then the
  latest activity, then Metas without a lead. Nothing is pulled out of the tree.
- **A Meta's row there is its leading thread's row** under the Meta's name, so the mark answers, and settle,
  snooze and right-click work as usual. It keeps its project's own icon, as every thread row does (dec_43dx7ubi5ibu).
  A Meta is gray and opens Meta Details beside the open thread when nobody leads it, its thread isn't loaded, or the
  Space, the machine filter or Filters leave that thread out (**Hidden**).
- **By Meta and By group are the ordinary thread list** with only these threads, so Needs you, Working, Snoozed,
  Settled, superpins, folding, sorting and nested threads are the list's own.
- **By Meta's groups are the Metas without a parent**, under a label for each kind. The threads of the Metas below
  one list in its group. A Meta below is a group of its own inside it only when several threads work on it. A Meta
  that works alone is just its thread's row, with the Meta's name after a title that doesn't say it.
- **By Meta's groups can't be changed there:** no dragging, renaming, moving, pinning or new thread in a group,
  because Metas decides what belongs where. Settling, snoozing, folding and sending to a whole group work. A
  Space can't be made from one either, or hold it. A thread's own menu still shows and changes its real group and pin. An ordinary pin doesn't lift a thread, or its
  whole Meta would go above the areas. Superpins do.
- **"N started"** hides or shows the started threads in both. Under a Meta they have a dashed line. A Meta with
  nothing but started threads below it starts folded.
- Each kind heading folds in both arrangements (dec_arc3iqs3crlx). The tree counts top-level Metas. By Meta counts active threads under the root kind, including subgroups. A fold there leaves copies in Superpinned and Needs you alone. The two arrangements retain separate choices.
- Shift-click a Meta’s arrow to fold its whole branch, including nested Metas. Open it normally to
  see just the next level, or Shift-click again to open the branch (dec_4p25x3qgoflo).
- **What kind of Meta a thread leads shows beside its name** in every list of the sidebar, search results too (`tkstang/meta-kind-icons`). A captain's own line in Captains has none.
  **Settings → TS Code → Metas → Thread list** has Icon, Word or None, before or after the name (dec_2wkrt63shyux), per
  device. The icons have three sizes, and a muted color for less attention (dec_lzoygery74dd): layers for a
  portfolio, infinity for an area, target for a project and rocket for a mission, as in the Metas plugin for Obsidian (dec_vaqxrcdc7l6r). A word is in brackets or behind a separator.
- **It takes the place of the words Thomas typed into such names.** A row leaves out a title's own "(Area)", in any of
  the forms the setting offers, when it says the same kind. The title itself doesn't change, and the hover card shows
  it as typed, always with the icon to its left, whatever the setting (dec_wwqttotoc5yz). T3's card cuts a very long title short. An icon stays when a long name is cut short. A thread that only contributes has neither. With None the
  Metas arrangement still writes the kind of a Meta below another one.
- **Spaces, the machine filter and Filters apply.** The view shares the list's Space, as Inbox does. A parent
  stays for a child in the Space. Metas without a thread show only in All.
- **One icon for Metas** (dec_udaetbgosu2j): its own drawing, on the button, gray Metas, thread details, the panels
  and Settings, with a version for light and one for dark. The drawing isn't published yet, so **never commit it here**.
  `fork/build.sh` copies it from `~/.local/share/ts-code/metas-icon` into `components/metas/private`, which Git ignores. A build
  without it, such as GitHub's, shows Lucide's boxes in `--metas` from `index.css`, a blue that isn't the Vault icon's purple
  (dec_7kn25ozekwjy). The project's icon is a file on each Mac, set in T3.

Agent calls, not decided by Thomas: a Meta with several parents lists once, under the most specific one. Settled
started threads stay out. Search in this view finds every thread. The arrangement and folds are kept per device.

## How it works

- `packages/tscode-shared/src/metasView.ts` decides who belongs, builds the tree and writes the kinds. It has no web code, so
  the phone can use it.
- `useMetasView.ts` joins the [Metas reader's](metas-panels.md) index with T3's record of who started each
  thread, which [nested threads](thread-nesting.md) already reads and keeps. It asks only while the view is
  open, for open threads in every Space and the loaded threads between them and a Meta's. A link that
  runs through a thread this device hasn't loaded stays unknown. A thread placed under another by hand
  counts as started by it while that one is there.
- The index is read again each minute while the view shows. Before that, the button's count and the kinds
  come from one read when the sidebar starts, and one when a thread opens. An outage keeps the last answer and says how old it is.
- By Meta and By group narrow `spaceReveal.includes`, the rule a held Space uses. That is why drags and counts need
  nothing extra. Hiding the started threads or changing the arrangement clears the selection.
- `CompactThreadRow.tsx` and `attentionIcon.tsx` are shared with [Captains](captains-list.md).

- By Meta gives the list copies of the thread shells with a stand-in group (`meta:<id>`) and hands group nesting its
  own links. Only `partitionSidebarThreads` gets them, so Spaces, filters and search see the real threads. Whatever
  acts on one thread or a selection takes the real shell back first (`realThread`). Keep it that way: a stand-in group
  must never reach the server, a Space or a saved link. `isMetaGroup` tells one by its ID.
- Threads of different trees never nest, even when one started the other. Each leads a Meta of its own, and the nest
  would hide it (`familyOf`).
- Search and project folders: search uses the real threads, and By Meta shows no project folders.

## Ports

On iPhone, save the reader in **More › Settings › Metas** to add **Metas** under **More**. The address and
token stay in the phone’s keychain. Settings checks the connection on save. While Settings shows its status or a
thread list shows Meta kinds, the phone reads the index once a minute. Reads stop in the background or
when a thread covers the list. A refused token clears the index until a read succeeds.
The phone uses the Mac’s default kind icons after the name. Nested Metas keep the kind in the caption too.
The three arrangements and **N started** sit under the title. Each level is indented. A gray Meta opens a
small sheet explaining why its thread can’t open. The phone has no Details or Files panels.

The two thread lists follow Chats, including its Space and filters. Needs you has its own Inbox on the phone.
**By group** shows nested groups as in Chats. **By Meta** keeps descendants in the outermost group to leave
room for their titles. The phone follows the Mac’s shared hand-made nests as well as the recorded launch links. Search looks beyond Metas in the same Space.

For a private release, run `node fork/phone-metas-icon.mjs <source-dir>` on an unpacked source copy before
building. It refuses Git checkouts. Skip it to keep the boxes.

## Updating T3

Upstream files it edits: `Sidebar.tsx`, `SidebarChrome.tsx`, `SidebarThreadRow.tsx` (`leading` and `titleNote`), `RightPanelTabs.tsx`, `SettingsSidebarNav.tsx` and `index.css`.

Checks after a T3 update:

- Open the view, switch between Metas, By Meta and By group, hide the started threads, pick a Space, then go back:
  the list is where it was.
- In By Meta, right-click a heading and a thread: Edit group is off, and the thread shows its real group.
- At the narrowest sidebar every footer button still shows whole, also beside an update. Usage and Wrapped
  give the fork's buttons their room there, and the command palette opens both. Once
  [More](sidebar-icons.md) is used, the last icons move into it instead.
