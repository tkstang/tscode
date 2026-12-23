# Open as split

Branch `tkstang/open-as-split-<nightly>`, cut from the finished `thread-nesting`. It opens the
selected threads, or a group's, as one split. Edits in other files are marked
`(tkstang/open-as-split)`.

**Why.** Putting several threads side by side took a drag into the chat. Thomas settled how a menu
item for it should work on 2026-12-14, but it was never built. They noticed it missing on 2026-12-23
and asked for it, from a group or from several selected threads.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and
> ask Thomas. When they agree, record the new decision with `replaces` and update this page in the
> same change.

## Behavior

- **Open N threads as split** in the menu of several selected threads, of a thread group, and of
  several selected groups. With more than 6 it reads **Open 6 most recent as split**.
- The same item in the menu of the **Needs you** and **Working** headings (right-click or ⌘-click),
  for the threads that section lists, also with the section closed. Thomas asked for it to watch all
  working threads at once (2026-12-23). The split keeps its threads: one that finishes stays in it,
  and one that starts later does not join. Branch `tkstang/section-split-<nightly>`, cut from the
  combined build after `reply-asks`, whose heading menu it extends.
- Six is the most a split holds (`MAX_SPLIT_PANES`), and a notice says how many
  were left out (dec_yypeppg432fc of the `custom-t3` Meta). "Most recent" is the time the sidebar's
  Recent activity order uses. The item first offered 7, which a split can't hold, so it now says 6
  (dec_ukxelsa246zg of the `t3-home-design` Meta).
- Up to three threads sit side by side, more in two rows. Panes follow the order the threads were
  Cmd-clicked in; a Shift-click range and a group follow the sidebar's order.
- The thread on screen keeps the focus when it is one of them. Otherwise the first pane gets it.

Agent calls, not decided by Thomas: a group leaves out its settled and snoozed threads, as its
message does, while a thread selected by itself always opens; a split that already holds exactly
these threads comes back as it was laid out; opening takes a thread out of any other split, since a
thread belongs to one at most; the items are missing in a Space window and a narrow window, where
splits don't show.

## How it works

`splitOfThreads` in `splitPanes.logic.ts` builds the split, `openTogether` in the store saves it, and
`openAsSplit.ts` under `components/sidebar/bulk/` picks the threads and shows the notice. The route
then goes to one of the threads, which is what puts a split on screen.

## Known gaps

- **A group's threads in a closed section are left out.** With Working folded, opening a group skips
  its working threads: the menu counts them, but `openThreadsAsSplit` in `Sidebar.tsx` looks each
  thread up among the rows on screen. Fixed on `tkstang/open-as-split-6683` (ba71c3b971), not merged
  here yet.
- Thomas asked on 2026-12-23 for the same item on the **Needs you** and **Working** headings, to watch
  all working threads at once (dec_vaxzn7x5xl65). It is built on `tkstang/section-split-6683`, not
  merged here yet.

## Base and upgrade

Port it last: it needs `splits`, `bulk-send` and the activity time of `sidebar-sort`.

Upgrade checks in the combined app:

- Select four threads and open them: two rows of two. Resize them, open another thread, then open
  the same four again: the sizes are kept.
- Open a group of more than six: six panes and one notice.
