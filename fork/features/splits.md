# Split panes

Saved splits show up to six threads at once as a grid of rows and columns. The route decides
what is on screen: a routed thread that belongs to a saved split shows that split with its pane
focused, and any other thread shows alone, as upstream shows it. The focused pane is upstream's
normal routed chat, with its right panel and terminal. The other panes are upstream's embedded
ChatView, the mode pop-outs and side chats use.

Threads open in a split by dragging them onto the chat (from the sidebar or the command palette), by
Option-clicking them in the sidebar, or all at once from a selection or a group
([open-as-split.md](open-as-split.md)). A shortcut opens a new thread beside the one on screen
([new-beside.md](new-beside.md)); until it is sent, its pane shows only its text while unfocused. A pane can be expanded over the grid and brought back, or the
grid collapsed to one thread, which offers it again for an hour.

Thomas asked for splits on 2026-12-10: at least two columns by drag and drop, ideally four or six panes
with sizes they can drag. It had to stay easy to carry on a fork. The community pull requests they
had been following each conflicted in many upstream files, so this was built fresh on the embedded
chat, which upstream maintains.

Branch `tkstang/splits-<nightly>`. The feature lives in `apps/web/src/splitPanes/`. Upstream
edits that need a comment are marked `Fork: split panes`; the smaller ones carry no marker. Decisions live in the `custom-t3` Meta; each one below carries its ID
(`dec_…`). Read them there with `metas orient custom-t3 --part decisions`. Some rows cite a stated
preference (`mem_…`) instead; read it with `metas record get <id>`.

> **Before changing anything here:** if a change would reverse or weaken a decision or stated
> preference below, stop and ask Thomas. When they agree, record the new decision in `custom-t3`
> with `replaces` and update this page in the same change.

Saved splits are stored per browser profile in localStorage under
`t3code-fork:split-panes:v1`. Only the layouts are saved, with grids collapsed
in the last hour. Which pane is expanded is not saved.
Nothing syncs between devices or reaches the server.

## Base and upgrade

The branch is cut straight from the nightly tag. It does not depend on any other fork branch.

Upstream files it edits, each by a few lines:

- `routes/_chat.tsx`: renders `SplitAwareThreadRouteView` in place of `ThreadRouteView`. This
  is the only change in that file.
- `components/chat/threadContextDrag.ts`: the drag carries the dragged thread refs, a
  `folderMove` flag and its release point. Adds `useThreadContextDragActive` and
  `readThreadContextDragGhost`.
- `components/Sidebar.tsx` and `components/CommandPalette.drag.ts`: pass those refs (and
  `folderMove` for a project-folder move) into the drag.
- `components/chat/useComposerStash.ts`, `components/chat/ChatComposer.tsx`,
  `components/chat/useChatShortcuts.ts`: each embedded composer claims only the keys pressed in
  its own pane.
- `components/chat/MessagesTimeline.tsx`: a chat that was just built, as a pane is when it loses the
  focus, holds its scrolled position while the list re-estimates the rows above.
- `components/ChatView.tsx` and `lib/sideChatPane.ts`: `showsComposerStrip` keeps the strip under
  the composer in an embedded chat that asks for it.
- `components/CommandPalette.tsx`: focus goes back to an opener inside a side chat pane.
- `hooks/useThreadActions.ts`: archive and delete leave the route to the split
  (`splitTakesRouteOnRemoval`).
- `keybindings.ts`: `pinShortcutCommand` pins a replayed key to the command it already
  resolved to.
- `test/fakeEnvironment.ts`: `deleteFakeThread` for the browser tests.

On earlier nightlies the branch merged without conflicts. The fixes needed so far were for
changed upstream code, not text conflicts: 6120's project-folder drag needed to carry the
dragged thread, and 6183 removed a test mock the browser tests used. Upstream changes to portal
ownership, shortcut scope or the right panel can break splits without a type error, so run the
tests in `splitPanes/` (especially `SplitWorkspace.browser.test.tsx`) on every upgrade.

Upgrade checks in the combined app:

- Drag a sidebar thread onto a lone chat. A preview shows the half it will take; drop it and a
  two-pane split opens without the chat reloading.
- In a split, drop near a pane's edge to halve it, at the very edge to add a full row or column,
  and in the middle to show the thread there.
- Option-click a sidebar thread: it opens in half of the pane on screen. A plain click still
  navigates.
- Click inside another pane: it takes the focus, with the caret where you clicked in its
  composer.
- In two long threads scrolled partway up, click from one pane to the other and back. Neither chat
  may jump, not even for a frame; no test covers that.
- Expand a pane, then use Back to grid. Use Collapse grid on another pane. Then use Resume grid.
- Drag a divider. Arrow keys and a double-click on a divider also work.
- Drag a thread onto a project folder in the sidebar. It moves without a split preview, and an
  expanded pane stays expanded.
- Pop out a thread that is in a split and open a diff in the pop-out. The main route stays where
  it is.
- Archive the focused pane's thread. The route goes to the next pane instead of a new draft.

## Layout and opening a split

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Why                                                                                                                                                                                                                   | Decision                                                                                                            |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| A split is a tree of rows and columns with up to 6 panes (`MAX_SPLIT_PANES`). A thread belongs to at most one split; adding it to one takes it out of any other.                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Thomas asked for a grid: at least 2 columns, ideally 4- or 6-way. Each pane is a live chat, so there is a cap.                                                                                                        | Thomas, 2026-12-10 and 11 (mem_zzu2aj3ufv7a); the cap agent call                                                    |
| The route decides what shows. Clicking a sidebar thread that is in the open split focuses its pane. A thread in another split opens that split. Any other thread shows alone, and the split stays saved. The sidebar itself is not changed.                                                                                                                                                                                                                                                                                                                                                                                                | Thomas's stated rule for sidebar clicks.                                                                                                                                                                              | Thomas, 2026-12-10 (mem_7j7ffnerfvok; its replacement mem_zzu2aj3ufv7a leaves this rule out but does not change it) |
| Panes other than the focused one are upstream's embedded ChatView, as in pop-outs and side chats, with no right panel or terminal of their own. They keep the strip under the composer (machine, checkout, branch), so a chat doesn't move when its pane gains or loses the focus.                                                                                                                                                                                                                                                                                                                                                         | Reviewed as the right base; it keeps the upstream edits small. Without the strip, each chat shifted when the focus moved, which bothered Thomas (2026-12-23).                                                         | agent call (finding mem_zgkqluy3n3z5)                                                                               |
| While a thread is dragged, the whole chat area above the composer takes the drop. A lone chat splits toward the nearest edge. In a split, a drop within a third of a pane's width or height from an edge splits toward that edge. Bands of 32 px (`BESIDE_BAND_PX`) along the edge add a full pane instead: the band at the very edge goes beside the outermost row or column on that side, each band further in one level closer, down to beside the pane itself. Past the bands the drop halves the pane. If the chosen place has no room, the other places on that side are tried. The middle of a pane shows the dropped thread there. | A drag must not have to cross the screen: the first build's only target was a 96 px strip at the far right. Thomas asked to halve any pane either way, and to add a full pane beside, above or below an existing one. | Thomas, 2026-12-11 (mem_zzu2aj3ufv7a)                                                                               |
| A preview shows where the drop lands, labelled "Split left/right/up/down", "New column", "New row", "Show here" or "No room to split here: show instead". It uses the real threads and saved weights, and the drop goes by where the pointer was released.                                                                                                                                                                                                                                                                                                                                                                                 | So the drop matches the preview in every case (commits 618181ced1, 2b88a28bd7).                                                                                                                                       | agent call                                                                                                          |
| "Show here" puts the dropped thread in that pane and takes the pane's thread out of the split. If the dropped thread was already in the split, the two swap. If the pane was the focused one and this was not a swap, the route follows the new thread; a swap leaves the route on its thread.                                                                                                                                                                                                                                                                                                                                             | not recorded                                                                                                                                                                                                          | agent call                                                                                                          |
| Dropping a pane on itself does nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | A slip while clicking a pane's title can't rearrange the grid (code comment).                                                                                                                                         | agent call                                                                                                          |
| A drop over a pane's composer attaches the thread as context, as upstream does.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Keeps upstream's drag-to-attach working.                                                                                                                                                                              | agent call                                                                                                          |
| Dropping several threads opens as many as the 6-pane cap allows and warns "Opened N of M threads". "Show here" takes only the first and says so.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | not recorded                                                                                                                                                                                                          | agent call                                                                                                          |
| Option-click on a sidebar thread opens it in half of the focused pane (or of the lone chat): to the right, or below when the pane is taller than wide, else the other way if only that fits. Option-click with another modifier, on a button or link, or on a thread already in this split keeps the sidebar's plain click. With no room it shows a warning toast.                                                                                                                                                                                                                                                                         | Opens a split without a drag. The sidebar gives that click no meaning of its own (code comment).                                                                                                                      | agent call                                                                                                          |
| Each pane is drawn at least 320 × 240 px (`MIN_PANE_PX`). A grid that needs more than the window scrolls. Otherwise it fills its area by percentage, never by a measured size. A saved size below the minimum is drawn at the minimum.                                                                                                                                                                                                                                                                                                                                                                                                     | A measured size is rounded, so in a zoomed window it could be a fraction of a pixel too large; scrollbars then flashed on every frame and the whole split shook (Thomas, 2026-12-23).                                 | agent call                                                                                                          |
| Splits show only on wide windows (not `max-md`). In a narrow window the routed thread shows alone, drops and Option-click are off, and the split stays saved. A draft joins only by its shortcut (new-beside.md).                                                                                                                                                                                                                                                                                                                                                                                                                          | not recorded                                                                                                                                                                                                          | agent call                                                                                                          |
| Opening or closing a split never remounts the chat on screen: the routed chat keeps one element tree, whose wrappers have no box while it is alone.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | A remount would rebuild the chat on screen (code comment).                                                                                                                                                            | agent call                                                                                                          |
| Splits saved by earlier builds as a single row (`panes` and `ratios`) still open, as one row. Malformed entries, repeated threads and panes past the cap are dropped on load.                                                                                                                                                                                                                                                                                                                                                                                                                                                              | not recorded                                                                                                                                                                                                          | agent call                                                                                                          |

## Focus, expand, close and resize

| Behavior                                                                                                                                                                                                                                                                       | Why                                                                                                                                                        | Decision                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A click anywhere in a pane focuses it, except on a control (buttons, links, inputs, menus, chips in its composer) or when text is selected. A click in its composer keeps the caret where the click landed, even if upstream focused the thread's terminal.                    | Thomas wants a click anywhere in a pane to focus it, not only its title.                                                                                   | Thomas, 2026-12-11 (mem_pvumwfsxbmv6)                                   |
| In a grid the focused pane has a thin primary-colored bar along its top. The lines between panes lie over them and take no space.                                                                                                                                              | Thomas likes seeing which pane is selected (2026-12-23). A border would make a chat a pixel smaller in some panes and lay it out again as the focus moves. | agent call                                                              |
| A pane moves by dragging its title; the focused pane has a grip at the top center for this. Headers below the top row don't drag the window.                                                                                                                                   | Upstream's header drags the window, so the focused pane needs its own handle (code comment).                                                               | agent call                                                              |
| Every pane has Expand, Collapse grid and Close at the end of its header. Expand shows the pane alone over its split, which stays saved; Back to grid returns. Collapse grid ends the split and keeps that pane's thread alone.                                                 | Thomas wanted both ways, and to end a grid without closing each pane.                                                                                      | dec_yxrkzhnk6hzl, dec_2opcksvkg2xf                                      |
| After Collapse grid, the thread that was kept shows Resume grid, also after a reload. It brings back the same panes and sizes, and goes away after 60 minutes or once that thread is in a new split.                                                                           | Thomas asked for a way back that doesn't linger.                                                                                                           | dec_fyn6lldwzw7c (working direction)                                    |
| Only that thread offers it. Threads that were archived or are in another split by then are left out, and with none left it isn't offered. A new collapse to the same thread replaces it.                                                                                       | A resume must not take apart another split.                                                                                                                | agent call                                                              |
| Closing the focused pane works like archiving it: the route goes to the next pane. A split left with one pane ends.                                                                                                                                                            | not recorded                                                                                                                                               | agent call                                                              |
| Expansion ends when another pane of the split takes the route, when a thread is added to the split, or when the pane leaves the split. A thread dragged over an expanded pane brings the grid back while the drag lasts.                                                       | So a thread is dropped on the layout it changes (code comment); a return to the first pane does not expand it again.                                       | agent call                                                              |
| In a grid the thread-details card is hidden and opens from its header button. Alone or expanded it shows as usual.                                                                                                                                                             | The card would jump between panes with the focus and reflow each chat. Thomas asked whether it should disappear in a split (2026-12-11).                   | dec_umigrl4oajy7 (agent call)                                           |
| Dividers work in both directions. A drag previews and saves once, on release; Escape cancels it. Arrow keys move a focused divider by 2% of its row or column. A double-click evens out its row or column when there is room. A divider never pushes a pane below its minimum. | Thomas wanted sizes they can drag.                                                                                                                         | Thomas, 2026-12-10 (mem_zzu2aj3ufv7a); keys and double-click agent call |
| A resize saves only its own row or column, and is dropped if the split changed while dragging.                                                                                                                                                                                 | Other rows may be drawn larger than saved to fit the window (code comment).                                                                                | agent call                                                              |
| Known limit: upstream's right panel picks inline or sheet by window width, not pane width, so it can squeeze a narrow focused pane.                                                                                                                                            | Upstream behavior (code comment).                                                                                                                          | not changed                                                             |

## Keyboard, panels and pop-outs

| Behavior                                                                                                                                                                                       | Why                                                                                                        | Decision                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Each embedded composer claims only keys pressed in its own pane or its popups. Mod+S stashes only that pane's draft.                                                                           | Review finding: keyboard ownership had to be fixed before daily use.                                       | agent call (finding mem_zgkqluy3n3z5) |
| Closing the command palette opened from another pane returns focus to that pane, not the main composer.                                                                                        | Same review finding.                                                                                       | agent call                            |
| Terminal toggle, right-panel toggle and maximize, diff toggle and preview toggle pressed in another pane focus that pane first, then run for its thread. Right-panel close there does nothing. | Those act on the focused chat's panel or terminal, which other panes don't draw.                           | agent call                            |
| Opening a diff, file, PR or preview from another pane focuses that pane. Running a code block there shows a toast with a "Focus this pane" action instead of running.                          | Only the focused pane draws the right panel and terminal (code comments).                                  | agent call                            |
| A thread popped out of a split shows upstream's popped-out placeholder in its pane. Panel actions from the pop-out leave the main route alone.                                                 | The pop-out owns its panel (code comment). Review on 6120 found the interaction (rollup rol_xrhrpdxptmkf). | agent call                            |
| Dragging a thread onto a project folder in the sidebar is only a move: no split preview, no drop, and an expanded pane stays expanded.                                                         | Review on 6120 found the interaction (rollup rol_xrhrpdxptmkf).                                            | agent call                            |

## Lifecycle

| Behavior                                                                                                                                                                                                                                | Why                                                                                    | Decision                              |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------- |
| An archived or deleted thread leaves its split. A thread moved to another host this app is connected to is swapped into the same pane. This runs for every saved split, not only the one on screen, whenever a chat route is shown.     | Review finding: lifecycle of the focused pane had to be fixed before daily use.        | agent call (finding mem_zgkqluy3n3z5) |
| When the focused pane's thread leaves, the route goes to the thread it moved to, else the next pane in reading order, else the nearest one before it. Archive and delete then don't also open a draft or the sidebar's fallback thread. | Upstream's missing-thread handling would otherwise send the route home (code comment). | agent call                            |
| If that happens under Settings or Usage, the modal stays open and the next pane shows underneath. The route moves once the modal closes.                                                                                                | not recorded                                                                           | agent call                            |
| A thread hidden by the tag filter keeps its place and shows "Hidden by the current filter." Switching filters never rewrites saved splits.                                                                                              | Filters change often, and the saved split should survive them (code comment).          | agent call                            |
| A pane whose host is unreachable, reconnecting or failed to load says so instead of drawing blank.                                                                                                                                      | not recorded                                                                           | agent call                            |

## Not built

- **A hotkey that opens a split with a new thread.** Thomas asked for it on 2026-12-13: it opens the
  new-thread view beside the current thread, set to the same project and machine with that project's
  usual workspace choice, and adds the thread to the current one's group. It was put in a later batch
  (dec_p6kgfrilm4se) and never dropped.

## Key files

All under `apps/web/src/splitPanes/`:

- `splitTree.ts`: the layout tree, drop hit testing, previews, fitting and resizing. Pure
  functions. `MIN_PANE_PX`, `BESIDE_BAND_PX`. The tree and hit test are adapted from
  NickoGNS/t3code `fork/split-view` (MIT).
- `splitPanes.logic.ts`: saved splits, placing and replacing threads, lifecycle reconciling,
  which pane takes the route, and loading saved data. `MAX_SPLIT_PANES`.
- `splitPanesStore.ts`: the zustand store persisted under `t3code-fork:split-panes:v1`
  (version 1; only `splits` is saved). `splitTakesRouteOnRemoval` for upstream's thread actions.
- `SplitWorkspace.tsx`: `SplitAwareThreadRouteView`, the grid, route-owned shortcuts,
  Option-click and the focused pane's grip.
- `SplitSecondaryPane.tsx`: a pane that isn't focused: header, click-to-focus, caret, embedded
  ChatView, placeholders.
- `SplitDropOverlay.tsx`: the drop layer and its preview.
- `SplitDivider.tsx`, `SplitPaneControls.tsx`, `SplitLifecycle.tsx`.
- `copy.ts`: every string the feature shows.
- Tests: `splitTree.test.ts`, `splitPanes.logic.test.ts`, `splitPanesStore.test.ts`,
  `SplitWorkspace.browser.test.tsx`.

## Constraints shared with the rest of the fork

- English-only strings, kept in `splitPanes/copy.ts`; the translation catalogs stay untouched
  and the i18n step of `check:changed` is the accepted failure. (dec_a5lwoosesmiv)
- Keep upstream edits to a few lines, marked where they add a comment; the feature lives in its
  own folder.

## Ports

Conflicts that needed judgment when the feature moved to a new nightly (`fork/dry-run.sh` prints these).

- **6683** (2026-12-23), known gap: upstream #63563 opens chat file links in a dialog, which counts as a panel action. In an unfocused pane whose right panel was left open, that gives the pane the route, so the dialog can flash as it redraws.
