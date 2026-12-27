---
title: "Home recaps"
description: "Switchboard's short summaries of threads in Home's Inbox, and what a blocked thread needs in words."
---

# Home recaps

Code is marked `tkstang/home-recaps`. It adds two things to Home's Inbox (see [home-inbox.md](home-inbox.md)): recaps,
which are short AI summaries Switchboard writes when a T3 thread asks something or finishes, and the words a
[blocked thread](reply-asks.md#what-a-blocked-thread-needs) uses for what it needs. Decisions live in the
`t3-home-design` Meta (`dec_…` below).

**Why.** Many replies are long and say at the very end what they want. Thomas chose recaps on rows and in the preview on
2026-12-21, and approved a mockup of them in the new Inbox on 2026-12-27.

> **Before changing anything here:** if a change would reverse or weaken a decision below, stop and ask
> Thomas. When they agree, record the new decision in `t3-home-design` with `replaces` and update this
> page in the same change. What Switchboard sends is agreed with its Area thread.

## Rows

A row gets at most one line of text, on up to two lines, from one source.

| Row                                                   | Its text                                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| Unread result                                         | The first sentence of the recap's summary                                      |
| Blocked, and its reply says what it needs             | Its own words: the time, "no rush", what to do, and what kinds of thing follow |
| Blocked, without those words                          | The recap's first decision, else its first sentence                            |
| Question, approval, manual step, guest or stopped run | None                                                                           |

- **Questions and approvals have none** because Thomas finds a question's text on a row noisy (dec_kvb6p7wwyp23). That is
  newer than the first design, which put recaps on every row.
- **The thread's own words win.** It knows what it asked, and a recap can get it wrong.
- **A recap never changes a row's mark, place or count.** In a sample of 20, 2 listed a decision the thread hadn't asked
  for, so a decision on a result shows only in the preview, as "Might want an answer".
- **A result without a recap looks as it did before.** About 3 in 100 updates get none.
- **A late line waits.** Rows hold still, and a line would push down the ones below. So once the list is in use, a new
  recap shows in the preview at once, but on the row only on the next visit or when new work is taken in.

## Preview

- The recap is on top: its summary, then each thing the thread needs with "Clear-cut" or "Needs thought", why, and a
  suggested answer. The full reply always stays below, since 4 of those 20 recaps missed something that mattered.
- What a blocked thread says it needs is joined to the recap's decisions by label, such as D1. Without labels, only one
  need and one decision are taken for the same. A decision that matches no need is left out.
- With a question card, only the summary and the suggested answers show: the card has the question. An approval gets only
  the summary, because Switchboard never sends an approval's content to the recap's model.
- **Suggested replies** sit above the reply box. One puts its text in the box and never sends it, and asks first if that
  would replace something Thomas typed.
- A recap shows only for the request or run its row stands for: by request ID when both sides know it, otherwise by T3's
  own time. While Switchboard doesn't answer, the last ones stay, dimmed, with their time.

Catch up has none. Its report is already a summary, by the captain itself.

## One kind of need, and the order

Thomas asked on 2026-12-27 that Home reflect the kinds of Blocked threads. Buttons in the bar show only those that
need one kind, as above the sidebar Inbox. They all keep their place, since one that came and went would move the list or
the others. The choice ends when new work of another kind is taken in. Blocked threads list the quickest first, then those that give no time (agent
call); the sidebar Inbox's choice of Newest first doesn't apply here. A manual step stays before them.

## Setting

**Recaps** is in Home's options button, once a Switchboard endpoint is saved, and in Settings › Custom T3 › Home: **Rows
and preview** (default), **Preview only** or **Off**. The last two also hide a blocked thread's own words on rows. With
recaps off and other apps' sessions hidden, Switchboard isn't read at all.

## How it works

The recaps are a `recaps` list in the answer of `GET /reader/home`, read by `homeReader.ts` ([home-reader.md](home-reader.md)).
`homeRecaps.logic.ts` parses them, matches one to a row and chooses a row's line. With an owner that sends none, or no
endpoint, only the parts that read a thread's own words show.
`homeInboxPass.logic.ts` holds the lines (`withLines`) and the chosen kind with the list. Labels come from
`replyNeeds.logic.ts`; replies read before this change have none until their next run.

## Known gaps

- A subagent's question lists on its parent without its request or time, so its recap can't be told apart and none shows.
- The label of a decision needs Switchboard to send it. Until then, suggested answers for a thread with several needs
  don't show.
- When an earlier report stands in for a quiet scheduled check, no recap shows: Switchboard's is of the check.

## Key files

- `apps/web/src/components/home/`: `homeRecaps.logic.ts` (tests in `homeRecaps.logic.test.ts`), `HomeRecap.tsx`,
  `HomeInboxKinds.tsx`; the held lines in `homeInboxPass.logic.ts`.

Storage: `recaps` in `localStorage["tkstang:home:reader"]`, per device.
