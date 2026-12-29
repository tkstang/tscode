---
title: "Notes beside an answer"
description: "Text typed beside a picked option goes with it, and a question can be closed to reply in text."
---

# Notes beside an answer

Code is marked `tkstang/answer-notes`.

**Why.** Upstream's question card sends either an option or typed text. Picking an option takes the text out of the
answer, and typing takes the pick out, so answering "I have notes" lost the notes. Closing a card to answer in your
own words worked only for some questions. Both were asked for on 2026-12-24.

## Behavior

- A pick and typed text go out together, whichever came first, in the thread's card and in Home's and the
  sidebar's. Attachments stay with the pick too. The agent reads `I have notes`, a blank line, then
  `Note: it flickers`. With several choices, the note is one more item in the list.
- Beside a note, picking a chosen single option again unpicks it, so the text goes alone.
- On the Mac, picking an option of a single-choice last question in the thread's card still sends at once, as upstream does.
  Type the note first.
- **Close and reply in text** is the ✕ on a question the agent waits on, such as Claude's. T3's server refuses to
  dismiss those, so closing answers every question on the card with a fixed text: end the turn and wait for the
  next message. Picks are dropped. Typed text and attachments move to the message box.
- A question that didn't stop the agent, such as Codex's async ones, already had T3's own ✕. That still closes it
  without telling the agent: the text above would end work that never depended on the answer.
- Esc or a click elsewhere on the sidebar's popover only hides it, and Home has no ✕. Open the thread to close a
  question. To answer there in your own words, type without picking. The thread's card keeps its
  own draft, so text typed in one doesn't show in the other.

**Some questions keep upstream's behavior,** because the answer is first compared with the options and a note would
break the match: options with values of their own, questions that declare whether they take free text or need an
answer (Muse, Antigravity, other ACP agents), prefilled ones and Claude's question about compacting a resumed session. Those, and questions without
options such as an MCP server's form fields, get no new ✕.

## How it works

- `packages/tscode-shared/src/answerNotes.ts` holds the rules. Its functions have the names of the ones they
  replace in `state/pendingUserInput.ts`, so upstream files change only what they import.
- `state/threadRequests.ts` treats a closing answer as unanswered. Upstream's own recovery, which also runs after
  Stop, then moves the typed text and attachments to the message box.
- `usePendingThreadRequests.ts` sends the closing answer, and keeps the text where upstream would set it aside.

## Known gaps

- Voice mode’s answers keep upstream’s behavior. Voice can close a question, with or without his
  words ([voice.md](voice.md)). Dictating into a question's text box doesn't
  differ from typing.
- What upstream's recovery drops is dropped here too: an attachment over the limit, and text typed in one place while
  the question is answered in another. Unsent answers don't survive a reload.
- The agent may still say a line before it stops.

## Updating T3

Upstream files it edits: `state/threadRequests.ts`, `pendingUserInput.ts`, `questionAttachments.ts`,
`chat/usePendingThreadRequests.ts`, `chat/ComposerPendingUserInputPanel.tsx` and one placeholder in
`chat/ChatComposer.tsx`. One fixture in `ComposerPendingUserInputPanel.navigation.browser.test.tsx` has a `value`, so
those tests still cover upstream's setting aside.

If upstream starts sending a note with a pick, drop this feature's half of it. If its server starts to accept a
dismissal of live questions, use that for the ✕. `chat/answerNotes.browser.test.tsx` checks what the card sends.

## Ports

On iPhone, `PendingUserInputCard.tsx` and `use-selected-thread-requests.ts` use the same rules, exceptions and
closing answer. A fresh tap that leaves every question answered by a single option submits the request immediately,
in any order. It uses the same request ID and connection rules as **Submit**.
Type a note before the last pick. A note, typed answer, attachment, multi-select, minimum selection
count or any exception above keeps the whole request on **Submit**. A failed or unconfirmed response also needs
**Submit**, even after reopening the thread. For a live question,
**Close and reply in text** returns typed text and attachments to the draft when the question closes. An async
question keeps **Dismiss without answering**.
