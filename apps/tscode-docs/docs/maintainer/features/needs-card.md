---
title: "Needs you card in chat"
description: "The needs an agent's reply closes with, as a card whose answers go out as one message."
---

# Needs you card in chat

Code is marked `tkstang/needs-card`. Decided in dec_izxxqaygaq4c of the `tscode` Meta, 2026-12-28.

**Why.** Agents on Thomas's Macs end a reply that needs him with two lines per need
([reply-asks.md](reply-asks.md#what-a-blocked-thread-needs)). Markdown joins those lines into one paragraph, and he had to
type each answer. He chose a card he can answer from over a tidier list, and objected to buttons that only say A and B: "I don't
know what A and B is."

> **Before changing anything here:** if a change would reverse or weaken a rule below, stop and ask
> Thomas. When they agree, record the decision and update this page in the same change.

## Behavior

- **What work waits on comes first, then "No rush",** quickest first within each. A row has the kind's icon, its label such as
  D1, the words, the time and its answers.
- **A button names its option,** "A · Local, in stock", from the line itself (`(reply "D1 A: local" or "D1 B: cheaper")`) or from
  where the same reply explains that question. **A name is never guessed.** The option must be in the first list
  of options after a line that starts with the need's label, before anything that starts another question. Two different names for one
  letter give none, and neither do a whole sentence, code, or a label that two needs share. Then only the letter shows.
- **The words link to that explanation,** and **Back to D1** beside it returns. The label is the link when the words have links of
  their own.
- **On the Mac and iPhone, the last pick sends immediately** (Thomas, dec_gxgapag7t3xc). A click, tap or keyboard pick must leave every need
  answered by an option, even on a card of one. A page, a need without options or an open write-in field leaves sending to **Send**.
  Closing an empty field and picking an option counts. Restoring a draft, a failed or unconfirmed send, a stale Switchboard list
  or a snooze being saved never triggers a send.
- **Send** can still send a partial answer. Until then another click takes a pick back. The foot shows the message the picks make,
  such as "D1 A, D4 done". **Edit first** adds it to the message box after what is typed there. While the box holds an
  answer to a question, or a queued message, it refuses. After **Edit first**, changing picks never sends automatically. The user
  may still be editing the draft. If a row moves to the panel, the card remembers which answers went into the box.
  It offers **Send** again only when the remaining answers differ or the user chooses **Send from here instead**.
- **Send works as the message box does,** also with its choice to queue or steer while the thread works. It never touches what is typed
  or attached there. An open question or approval stays open: the message box would answer or decline it, and a card must not.
- **Without a reply part,** Do offers **Done**, Approve **Yes** and Review **Looks good**. Decide takes words.
- **Every need takes the user's own words too** (Thomas, 2026-12-28: with only Done "I can't say like 'I can't do this until
  tomorrow'"). **A pencil, "Write in", beside the buttons opens the field** (dec_bqrbdi5t7453: he didn't want a button or
  a field on every item). Without buttons the pencil says **Write in** beside it. Only a need answered on its own page has none. What a reply part
  says beside its replies, as in "or what to change", still shows.
- **A button never hides a condition.** When the reply part says more than which replies there are, as in "only after CI passes", or has
  two that would send the same, the row shows it as written and takes words.
- **Each answer identifies its need.** The whole reply counts, including hidden rows. When a label is missing or shared,
  the answer includes the question’s words so a “yes” cannot be mistaken for approval of another item.
  On a card with several needs, a row without a label or words takes only a written answer.
- **Only an agent's own finished message gets a card,** never the user's, a pull request or a file. One that streams or was cut off stays
  text.
- **Nothing is lost.** A line of another form stays text above the card. When a list or code stands among the needs, all of them stay
  text. "Answer on the page with Send: …" is a row with its link and no buttons. The message's copy button, and a copied selection,
  give the lines as written.
- **Only the newest block of a thread shows** (dec_32odm3ym2s2i, 2026-12-28). Older ones kept coming back while Thomas scrolled up
  through a thread. That covers every finished reply that closes with "Needs you:" lines, also those from before the card and those in a form
  it can't show. "Needs you: nothing" counts as a block too. A reply with nothing else in it keeps one faint line, **Needs you, replaced
  below**.
- **The newest stays after the user has written,** queued messages included, but goes quiet: readable, without buttons.
- **The hand among a message's actions** shows its hidden needs again, and hides them. They come back without buttons. The copy button
  always gives the message as written.
- **A leading v2 thread link can move a need to the panel** (Thomas, dec_f6laq2mqfjoa and dec_pietkxxvnlr2).
  Only whitespace, emphasis, a list marker or a label such as `D1:` or `D1.` can precede the link on the detail line.
  A mention later in the sentence, a link to this thread, any other link or a page with Send keeps the item here.
  A v1 link can open on another machine, so the panel cannot tell which questions belong to it.
  On the iPhone the link suffices. On the web the [panel's relationship rule](needs-you-panel.md#behavior) must also hold.
  While the first Metas read is pending, unresolved links stay visible without answer buttons. If it fails or Metas isn't set up,
  nesting and crews still count. Unrelated requests stay answerable here, even when this thread has open questions.
  Qualifying items are read-only until Switchboard answers. After the first list they leave the card, even when their questions have closed.
  The panel shows the open questions and sends answers to the asking threads. The report’s own items
  keep their answer positions. The hand brings listed items back to read, even when other items stay on the card.
- **Open questions take the place of the thread's own reminders.** When that hides the whole card, the faint line reads
  **Needs you, above the message box**. The panel's rows are this card's.
- **Hiding never moves what is being read.** Needs on the screen when a newer reply replaces them keep their size, with controls that do
  nothing, until their message is out of sight or the user is back at the end of the chat. In a page loaded later they are hidden from
  the start.
- **Old needs stay visible when hiding them could hide other text.** If the chat can still show a card, it has no answer buttons.
  This can happen with code, a heading, a table or a quote, further items in a list, an item with its own name such as "Next:",
  or more words under "Needs you: nothing". Text after the needs stays. Lines of another form in the middle of a reply are no
  closing block at all.
- **A reply with text after its needs counts as the newest too,** since the sidebar also says that it needs the user.

Agent calls, not decided by Thomas: a fork has the same reply with a card of its own, which can be answered there; answers in the user's own
words put each answer on a line of its own; picks are kept until the app restarts.

## How it works

- `replyNeeds.logic.ts` finds the needs for both the sidebar and the card. The Mac's sidebar counts listed
  needs too, until the [whole report is handled](reply-asks.md).
  `readClosingNeeds` also gives what is around them. `needsCard.logic.ts` adds the answers, the names and the message they make.
- `newestWithNeeds` in `replyNeeds.logic.ts` says which reply counts, and `aroundClosingNeeds` where its lines start and end. The phone uses
  the same two. The timeline asks once for all its messages, so a row knows from its first render.
- `useMessageNeeds` decides per message. The text before the needs goes to `ChatMarkdown` as its text and the card as its
  `footer`, so a selection across both is copied by one handler. `data-markdown-copy` holds the lines.
- The pick handler checks the updated answers with `allOptionsPicked` in `packages/tscode-shared/src/mobileSpaces`.
  Only that handler can start an automatic send. It uses the same message and sender as **Send**.
- `NeedRow.tsx` knows nothing of messages or Markdown, for other places that will show a need.
- `useNeedsReply` in `ChatView.tsx` is how the card reaches the thread and the message box. Scrolling goes through the chat's list, which would take back an element's own scroll.

## Updating T3

Upstream files it edits: `ChatMarkdown.tsx` (`footer`), `TimelineAssistantRows.tsx`, `ChatView.tsx`, `MessagesTimeline.tsx` and
`timelineRowContext.ts` (`needsReply`). If the message box changes how it picks between queue and steer, check `needsReply.ts`.

After an update, run `needsCard.browser.test.tsx`, then answer a card while the thread works.

## Ports

On iPhone, `NeedsCard.tsx` and `messageNeeds.ts` under `apps/mobile/src/features/needs-you/` use the same reply format. The last tap
uses the same `allOptionsPicked` check as the panel. Both require a current, complete Switchboard list for automatic sends.
After a failed poll or a return to the foreground, the last pick checks the list first.
An explicit **Send** still works when Switchboard is down.
For 300 ms the phone ignores a second tap within 44 points, even if **Send**, **Submit** or an approval has taken
the answer’s place. It accepts a tap farther away. Without touch coordinates only the time limit applies.
The panel takes the card’s place. A replaced card in view stays still until it scrolls away or the reader returns
to the end. The hand brings it back without buttons. Unsent picks belong to the thread and message, so reusing a
row can’t give another reply those picks. **Send from here instead** clears the card’s handoff after **Edit first**.
It leaves the message box intact.

The card reads the report’s leading links from its own row, even while the panel’s timeline loads.
Listed rows are read-only from the first render.
Once Switchboard answers, the hand can show them again alongside the report’s own buttons.
A recycled row keeps the visible subset by thread and message until it leaves view. Picks keep their original
positions, and `replyFor` gets every row, including hidden approvals. The Blocked reply scan also skips
listed rows when making swipe pages, so only the asking thread can offer that answer.

The tap captures the live thread’s choice to queue or steer. Before each attempt the card checks both feeds
for questions, approvals and an existing answer, even if the user has left the thread.
A lost connection leaves the result uncertain. **Send again** repeats those checks with the same message ID.
A permission, interaction mode or model change waiting in the composer requires **Edit first** so the composer
can apply it before sending. This also applies to **Send again**, which keeps the original warning.
Once the live thread confirms a mode and no send is pending, the phone clears that choice from the draft.
That lets later changes on another device reach the card, the panel and the Inbox.

**Write in** has a full row like the panel’s. An explanation opens over the chat so closing it leaves the reader
where they were.

## Known gaps

On the phone a text selection stays within one block. Use the reply’s copy button for the whole original message.

## Key files

Under `apps/web/src/components/chat/needsCard/`: `MessageNeeds.tsx`, `NeedsCard.tsx`, `NeedRow.tsx`, `needsReply.ts`. The rules are in
`packages/tscode-shared/src/mobileSpaces/needsCard.logic.ts`, with their tests beside them.
