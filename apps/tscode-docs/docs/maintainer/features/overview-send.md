---
title: "Overview Send"
description: "Answering the report on Overview, or messaging any thread it mentions."
---

# Overview Send

Code is marked `tkstang/overview-send`. It lets Thomas answer the report on Home's Overview, now shown as **Catch up** (see
[home-inbox.md](home-inbox.md)) without leaving it: send a choice, cite a line to the thread it is about, ask
about it in that thread's side chat, or message the captain or any thread the report links to. Decisions about
how it looks go to Thomas and are recorded in the `custom-t3` Meta.

The report lists what many threads need, often as lettered choices. Thomas asked on 2026-12-22 (UTC) to
⌘-click a choice and send it, and to cite and ask follow-ups from there. Later that day they asked
to message every thread the report mentions from Home. Together these replaced their choice of
2026-12-19 to have no reply box on Overview (dec_57tjgxjidrjp).

**The captain** here is whichever thread Overview shows, normally Thomas's chief-of-staff thread. It
needs no `[Capt]` in its title. The hat in the sidebar's footer
([captains-list.md](captains-list.md)) lists every `[Capt]` thread instead, with the same latest reply
cut to a line or two; nothing on this page works there.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas.

## Behavior

| Behavior                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Decision                                                                                            |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| ⌘-click on a choice in the report (a list item led by bold text ending in a colon, such as **A (recommended):**, or by a question ID such as **D3**) opens a small box under it, filled with the question's ID and the choice, such as `D3: A`, ready for extra text. ⏎ sends, ⇧⏎ adds a line, Esc closes. ⌘-click on a link or thread chip still opens it.                                                                                                | dec_oa2dyx5cyxq5                                                                                    |
| A choice goes to the thread that asked, not through the captain: the thread linked in that bullet or in a bullet it sits under. With no link it goes to the captain. When there is a linked thread, the box's **To** menu also offers the captain.                                                                                                                                                                                                         | dec_oa2dyx5cyxq5                                                                                    |
| Selecting text in the report shows **Send as answer**, **Cite** and **Ask in side chat**. Send as answer opens the box with the selected text. Cite opens it with the text as a quote and an empty field, aimed at the owning thread, not the captain, as Thomas asked. Ask in side chat opens that thread with a side chat whose draft holds the quote.                                                                                                   | dec_oa2dyx5cyxq5                                                                                    |
| A composer floats over the bottom of the report, so there is no scrolling to reach it, with the chat composer's card and round send button and none of its other controls. It defaults to the captain, whose next reply replaces the report.                                                                                                                                                                                                               | dec_3qcwx54rb2gq                                                                                    |
| Its target menu lists the captain and every thread the report links to, with a **Back to** button for the captain. Switching targets keeps the draft. The selected thread stays after a send or a new report, even if the new report drops its link.                                                                                                                                                                                                       | dec_3qcwx54rb2gq; dec_en5z3ahirzpj (agent call for retaining the target after a send or new report) |
| Leaving Overview keeps each captain's draft, selected thread and per-thread send warnings in the same window until reload. A pending send still updates the draft and warning for its original captain and target. Only the composer that started a send shows its success confirmation: after leaving and coming back, the box just clears. Emptying the box clears an unconfirmed-send warning, since the old message is gone; editing the text doesn't. | tsk_smsggtgrecv4; dec_pfbvt6tn7gvm for emptying the box                                             |
| A sent choice shows "✓ Sent to <thread> · <time>" on its line until the report changes. A failed send keeps the text and says so; when T3 can't confirm a send, the box keeps the text and says to check the thread first; ⏎ no longer sends, only **Send again** does.                                                                                                                                                                                    | dec_oa2dyx5cyxq5                                                                                    |

## How it works

`OverviewSendSurface.tsx` wraps the report's `ChatMarkdown` in `HomeOverview.tsx`. It marks the
report as a citation source (the `data-assistant-citation-*` attributes upstream's
`captureAssistantTextSelection` reads), catches ⌘-click in the capture phase, and finds a list
item's targets by walking up through list items to the nearest thread chip; chips carry their link
in `data-markdown-copy`, parsed with `parseThreadLinkHref`. `overviewSend.logic.ts` turns a choice's
lead and its parents' leads into the prefill. An unavailable thread chip requires an explicit recipient,
even when only the captain is available. Side chat stays disabled without a resolved owner. `OverviewSendBox.tsx` sends with
`startComposerTurn` in queue mode and treats an unknown outcome apart from a failure.
Reopening the same choice or citation keeps the draft and any warning. A different selection
gets a fresh box even at the same spot. The text, quote and recipient stay locked during a send.
`OverviewSelectionToolbar.tsx` uses upstream's `observeSelectionActions` and `useSideChat`. A send or side chat for a thread this client hasn't loaded uses the narrowest permission mode, never full access.
`OverviewCaptainBox.tsx` sits beside the report in `HomeOverview.tsx`, sticky inside the page's
scroller so it takes up its own room at the end; `threadsMentioned` finds its targets in the report's
Markdown. `overviewCaptainDraft.ts` holds its draft, picked thread and send states in memory, keyed by
captain, so they outlive the composer. Sent marks are keyed by captain, run, the item's place in the report and its prefill, so a new report starts clean and two choices named A stay apart. Only chip links on the hosted app's origin count as threads, since images and file links carry copy text too.

## Known gaps

- These boxes aren't the thread's real composer: no attachments, mentions, skills, model picker or
  shared draft. Thomas asked why not and accepted the simple box: the real one works only inside
  `ChatView`, so Home would need a hidden chat or a refactor of upstream's busiest file
  (dec_oa2dyx5cyxq5). **Open thread** is there for the rest.
- A selection that spans two threads' bullets goes to the thread of the bullet where it starts.
- Sent marks are per device.
- If the target's machine goes offline in the middle of a send, T3 waits for it to come back with no
  time limit. Until then that captain's composer stays locked, even after leaving Home; a reload
  unlocks it and drops the draft. The inline reply box also stays locked while waiting. Closing
  it or opening a different reply discards its draft and any later failure won't be shown.

## Key files

- `apps/web/src/components/home/OverviewSendSurface.tsx`, `OverviewSendBox.tsx`,
  `OverviewSelectionToolbar.tsx`, `OverviewCaptainBox.tsx`, `overviewCaptainDraft.ts`,
  `overviewSend.ts`,
  `overviewSend.logic.ts` (tests in `overviewSend.logic.test.ts` and
  `OverviewSendSurface.browser.test.tsx`), the wiring in `HomeOverview.tsx`
  and the reply's message id in `homePage.logic.ts`.

Storage, per device: `localStorage["t3code:custom:overview-sent:v1"]` (sent key to `{at, to}`,
newest 200).
