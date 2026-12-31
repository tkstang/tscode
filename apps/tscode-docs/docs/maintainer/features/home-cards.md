---
title: "Home cards"
description: "The Inbox one thread at a time: cards that turn by swipe, key or answer, with or without the list."
---

# Home cards

Code is marked `tkstang/home-cards`. It gives Home's Inbox (see [home-inbox.md](home-inbox.md)) a second width. With the list, the reader is
one card that a swipe turns. Without it, the card takes the whole page and its neighbors peek in at the sides.

**Why.** On 2026-12-29 Thomas agreed to a card view beside the list, with the questions at the bottom of the card and the thread above, and
asked whether the Inbox is then still needed as a tab of its own. The answer is one
Inbox with two widths instead of two pages: the same rows, order, filters, reader and keys. After some days of use, Thomas decides whether
the cards become its normal state. The design is in `designs/home.md` of the Meta `tscode`, "One Inbox, two widths".

> **Before changing anything here:** the rules of [home-inbox.md](home-inbox.md) and [needs-you-panel.md](needs-you-panel.md) hold
> here too. Stop and ask Thomas before weakening one.

## Behavior

While a [decision brief](needs-you-panel.md) is open, swiping and answer shortcuts pause. Escape returns to the question. The brief can take you to the reply that asked the question when the Inbox has it, or open the asking thread (dec_ku3frrqiqlwa).

- **Cards** in the bar hides the list, **List** or Esc brings it back at the same thread. The state lasts until a reload.
- **A swipe** with two fingers sideways turns the card, in both widths. It follows the fingers, and one gesture turns one card. A short one
  springs back, and the run-out does nothing. It is the gesture of the sidebar's [Spaces](spaces.md), read by the same `trackSwipe`. A scroll that
  starts up or down stays one, and a wide code block scrolls sideways itself. T3's own swipe through the history doesn't fire there.
  ← and → do the same.
- **Turning a card sends the options picked on it,** as one message per thread. Only picks made on it just now and still in sight go: not own
  words, which can be half written, nor picks from an earlier look or another pane, folded questions, or answers whose last send went wrong.
  J, K and Skip keep the picks unsent, for **Send**. A turn with nowhere to go sends nothing.
- **A number goes to that option of the question shown, and ⏎ picks it.** The design has the number pick. But a pick on a thread's last question
  sends at once, and one stray key must never send an answer (dec_mv3sqvpkwkof). W opens the field for own words. These keys and ← → also work
  while the focus is in the panel, unlike the Inbox's others, so 1 ⏎ 2 ⏎ goes through a thread's questions.
- **Questions start one at a time** in the Inbox, so that the conversation keeps its room. The panel's own button shows the full list. The
  choice is kept apart from the one for threads.
- **The conversation goes to where the question comes from** and marks it for a moment. It looks for the question's label in the reply of
  the run that asked, as the [card in the chat](needs-card.md) does. The run is found by the question's time, since threads use a label like D2 again
  later. An earlier reply shows above the latest one. Without a label or a match it starts at the top. It looks once more when a
  running reply ends. Once Thomas has scrolled a card or clicked into its text, it stays where he left it.
- **After the last card comes a page that counts** what was answered, snoozed, settled, kept and is still open. It offers the open ones again. The
  walk never wraps back to skipped cards by itself, as the list does.
- **Unread results are a walk of their own,** offered on that page. Settle is the main button there.

## How it works

`pass.full` in `homeInboxPass.logic.ts` is the width, so the list's own rules decide what comes next (`rowBeside`, `rowAfter`). `HomeInboxDeck.tsx`
places up to three cards, keyed by row, and `useCardSwipe.ts` moves them. The two beside the current one are whole previews that can't be
reached (`inert`), so a turn shows no empty card. Each loads its thread. With the list they are drawn only after the first swipe, so until then it
loads no more threads than before. `useAskedPassage.ts` scrolls.

The panel tells its card which question shows (`onShown`) and hands it what its keys and its leaving do (`QuestionsHandle`). `sending` in `answers.ts` names
threads, so the next card can be answered while the last one's answers are on their way.

## Known gaps

- When an answer ends a card, the one that slides out beside the next is the card before it.
- The phone has its own cards with rules of its own (`swipeAnswers.logic.ts` in the iPhone build). They aren't shared yet, since that
  build isn't on `main`.

Storage: `localStorage["tkstang:home:one-question-at-a-time"]` (`"false"` shows the full list), per device.
