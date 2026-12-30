---
title: "Edit Spaces on each Mac"
description: "How several Macs change the same Spaces, also offline, and why no edit is lost without asking."
---

# Edit Spaces on each Mac

Each Mac can change the shared Spaces, also offline (dec_gep75xsw72ej). When two changed them apart, the Mac that
comes second asks once which copy to keep. **No edit is lost silently:** if the app can't tell what happened, it keeps
both copies and asks. Combining two copies was built as a test and left out, because every later change to Spaces would
have to be right there too.

It shares what [following](follow-spaces.md#what-it-copies) copies, through the same service. The service has to
[require versions](https://github.com/tkstang/tscode/blob/main/fork/mobile-sync/README.md), or the app sends nothing.
A following Mac only reads the shared copy. An online phone with the write token can
[edit the shared documents](mobile-spaces.md#changes-from-the-phone). The editor takes those changes just as it
takes another Mac's edits.

[Thread nests](thread-nesting.md), [thread icons](thread-icons.md) and [Space snoozes](snooze-space.md) share the same settings and refresh times. They merge separately, even
while a Spaces question is open. Keep them out of the editing record so older builds can still read it.

## What to preserve

**Deciding**

- **One record holds what this Mac knows:** the content it last shared, one send without an answer, one takeover under
  way, and the copy turned down last. It is written before anything it describes happens.
- **Nothing waits between looking at this Mac's own copy and the next save.** After each wait for the network or a
  save, the round looks again. A click counts only for the two copies it showed, also for **Use it after all**.
- **A question isn't stored,** only that the documents it is about aren't agreed on. The rest follows from the copies, so
  it comes back by itself after a restart. Until he chooses, no older copy decides anything about those documents.
- **Only the service's list proves that a send arrived.** The same content can come from the other Mac.
- **"Refused" doesn't clear a send.** Chromium can repeat a request by itself, so the refusal can be about the second one.
- **Not known counts as changed.** Without a last shared copy, as when editing is turned on, any difference is a clash.
  A document whose last shared copy isn't known is still remembered. If one is missing on the service, nothing is sent.
- **Agree before asking.** What both copies have is saved as shared before any question opens. Otherwise undoing such an
  edit while the question is open looks like no edit, and what he undid comes back.
- **A choice replaces a whole copy, so the notice names every kind of thing that differs:** Spaces, their order, hidden
  items, the Automations Space, groups inside groups and superpins. Whatever a copy gets next has to be named there too
  (`describeDifference`).
- **A choice is settled once it is saved in the record.** From then on, a failure says that it isn't finished yet, never
  that nothing was replaced.
- **Never call an edit saved when it isn't.** The round checks this Mac's own copy before the network, so a failed save
  shows while offline too. For the project grouping it can't tell, because T3 hides that, so no other message says that
  changes are saved. A reload would bring the older copy back, so no message may suggest one as a fix.

**Copies**

- **Copies are compared as a restart would read them back** (`asReadBack`). Otherwise a left-out empty list looks like
  an edit. Never let that depend on this Mac's temporary Spaces.
- **Never used, empty, unsaved and gone are four things.** Only the first takes over the shared copy without asking.
- **An empty list of Spaces goes out only after the last one was deleted.** Turning editing on needs a Space here or on
  the service. A Mac that never had any takes over the whole shared copy, as following does. Settings says so before.
- **New Spaces get random ids.** An old Undo or an open "Delete Garden?" could otherwise hit a later Space with that name.
- A temporary Space with the id of one that arrives gets a new id. Undoing "is permanent" leads there.

**Taking over a copy**

- One copy is stored in four places that can't be saved together. So the whole of it goes into the record first, edits
  are refused (`takingOver` in `spaceFollow.ts`), and it is done once storage holds all of it. A restart finishes it
  before anything can be edited.
- **Putting the other copy back is a takeover too.** It differs in one thing: afterwards it counts as a new edit.

**Project grouping**

- **It is never sent by itself.** It lives in T3's settings, whose page refuses no edits, shows a value before it is
  saved and hides a failure. So whenever it isn't the one last shared, the app asks, apart from the Spaces. Other changes
  go out with the shared grouping meanwhile.
- **The one last shared is remembered apart from the Spaces, and only while this Mac still has it.** Once he changes it,
  none counts as shared until both have the same again. Otherwise, changing it back while another question is open, or to
  what the service happens to have, looks like no edit.
- **Another Mac's is set once,** and only over the one last shared. That one is forgotten first. If the app is cut short, it
  asks instead of trying again, because the old one can also be a newer choice.

**Turning it on and off**

- A Mac is off, [follows](follow-spaces.md) or edits, never two of them. When one becomes the other, editing wins until
  the switch is done (`readFollowing`), so stopping halfway never leaves both on.
- **A switch that doesn't work leaves the old mode and its token.** From following to editing, it first takes in what is
  shared, so there is nothing to ask. From editing to following, all of it has to be sent or chosen first.
- **Without a last shared copy, the question doesn't say that another Mac changed something.** That isn't known then, as
  when a Mac that was off is turned on again.
- **Only in the desktop app.** It has one page, so there is never a second one that saves an older copy. The
  [browser side panel](side-panel.md) runs the same code in another browser, with storage of its own, and can't turn it on.
- **Edits are refused while it is turned on,** as during a takeover. One made between the check and the switch would belong
  to neither. Only a project grouping still gets through, and that is asked about.
- What the service has when editing is turned on is remembered from that first look. If a document is gone right after, nothing
  is sent.
- It goes off only when nothing is left to send or choose. That is saved right after looking, and the token stays.
  A new token, but not a new address, can be entered while it is on.
- **Before going back to an older build or service,** turn editing off on every Mac. An older service ignores versions
  and would overwrite a newer change.

## Known gaps

- The copy that isn't kept has to be redone by hand, or put back whole in Settings until the next clash.
- A change that ends where it began leaves no trace, so another Mac's change to the same thing stays.
- Groups that were never put inside another and superpins that were never used stay absent on the service.

## Key files

`packages/tscode-shared/src/mobileSpaces/spaceEditing.ts` has the record and every decision, without network or stores.
`spaceEditor.ts` in `apps/web/src/components/sidebar/spaces/` does the rounds, and `spaceSharing.ts` beside it has Follow with its
question and the token. It uses the follower's code to read and take over.

## Check a change

`spaceEditor.test.ts` runs whole devices against the real service, and stops them between any two saves.
`spaceEditor.random.test.ts` lets two of them edit, fail, choose, and switch between Off, Follow and Edit at random. No edit may be
lost, unless the notice **named** it before he chose. After a change to the round, run more of it in `apps/web`, in several
processes with their own seeds (first, last, steps). More than about 200 in one process run out of memory, because each
restart loads the app again:
`SPACES_SEEDS=1-100-40 vp test run src/components/sidebar/spaces/spaceEditor.random.test.ts`. By hand, with two disposable
profiles and a local service: rename a Space on both while one is offline, restart that one, and try both buttons. The
switch needs the desktop app, or a browser with a stand-in for `window.desktopBridge`.
