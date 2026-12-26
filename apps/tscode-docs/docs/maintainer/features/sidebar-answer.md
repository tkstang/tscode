---
title: "Answer from the sidebar"
description: "Answering a question or approval from its mark in the sidebar."
---

# Answer from the sidebar

It draws on sidebar-calm's row marks and Home Inbox's cards. Code is marked
`tkstang/sidebar-answer`. The status mark of a thread waiting for input or approval opens a popover
beside the row, so it can be answered without opening the thread or switching Spaces. Web and
desktop only. Decisions live in the `t3-home-design` Meta.

**Why.** To clear a quick question without leaving the thread you're in. It was an idea from the
design review's options page; Thomas marked it Yes on 2026-12-22 and called it good after trying the
mockup on 2026-12-23. Thomas gave no reason of their own, but said the same day, about
Needs you from all Spaces, that the point is to handle everything that waits without switching Spaces
(dec_onktgfl3kqpn).

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop
> and ask Thomas. When they agree, record the new decision with `replaces` and update this page in
> the same change.

## Behavior

Thomas approved building sidebar version 2, which this is part of, in dec_lpyzunyb4vzt. The details
below are agent calls.

- The mark is a button in Normal, Calm and Zen: "Needs input. Answer here" or "Needs approval.
  Answer here". Enter and Space work. A click with ⌘, Ctrl or Shift still selects the row.
- The popover shows the thread's title, its latest reply, the question or approval, and Open thread.
  It uses Home's cards, so several questions, several choices, typed answers and the 1–9 and ⏎ keys
  work as they do there, and a draft started in one place is there in the other.
- A wait with nothing to answer in place opens the thread instead, and its tooltip says so: a step
  outside the thread, a guest's message, a secret or link card, and a subagent's request, which
  shows on its parent's row. So does a thread that is only **Blocked** on a question in its reply
  ([reply-asks.md](reply-asks.md)): it has no card, and its answer is an ordinary message. A
  question that loads with nothing to pick or type opens the thread once it has loaded.
- The popover stays where it opened while its row changes, moves or leaves the list. It closes on
  Esc, a click elsewhere or a second click on the mark, never because the app moved the focus. The
  draft is kept.
- It answers only the request the row showed. When that closes elsewhere, the popover says so, keeps
  the typed text on screen and offers the thread's next request behind a button.
- Sending shows progress and then closes the popover. A failure leaves it open with the draft and
  the error, or shows a toast if it was closed meanwhile. If T3 loses the confirmation, check the
  thread before answering again. The response may already have arrived. There is no Undo: an answer can't be taken
  back.

## How it works

- `sidebar/answer/sidebarAnswer.logic.ts` decides from the thread's shell whether a mark answers or
  opens. `userOnly` marks secret and link cards. **Never show those here**: a password would land in
  a plain text draft.
- `sidebarAnswerStore.ts` holds the one open popover, with the request's ID, the row's position and
  the window it was opened in, since a Space window can list the same thread as the main one.
- `SidebarAnswerPopover.tsx` sits beside the list in `Sidebar.tsx`, not in a row. Only while it is
  open does it subscribe to the whole thread.
- `home/useBoundRequest.ts` ties a card to one request, for the popover and Home's Inbox.
- `home/RequestCards.tsx` holds the cards, drafts and sends for both Home and the sidebar. A request
  is claimed before its answer goes out and stays claimed once the server has taken it, because it
  can list as pending for a moment longer. Neither place can then answer it again.

## Known gaps

- In Normal rows the "Input" and "Approval" labels are not buttons: hover replaces them with Snooze
  and Settle, so there is nothing left to click.
- Resting the pointer on another row shows that row's hover card over the popover.
- Attachments on an answer need the thread, as in Home.

## Updating T3

Upstream files it edits: `SidebarThreadRow.tsx` (the mark's props and the two hover cards' `disabled`),
`Sidebar.tsx` (one import, one element) and `test/fakeEnvironment.ts` (a thread's pending request
reaches its row).

Checks after a T3 update:

- Answer a question and an approval from the sidebar while another thread is open; the open thread
  stays open.
- With the popover open, answer the same question in another window: the popover says so.
- Do the same in a Space window: the popover opens there, and Open thread opens it there.

## Ports

None yet.
