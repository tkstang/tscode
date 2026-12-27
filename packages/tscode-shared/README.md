# @tscode/shared

Code of this fork that the web app and the phone app share. It builds on T3's packages, and T3's code never imports it,
so an update from T3 rarely touches it.

- `voice-mode/*`: voice mode's session, guards and tools.
- `mobile-spaces/*`: Spaces, captains, superpins and hide rules, and what is published for the phone.
- `answer-notes`: text beside a picked option, and closing a question.
- `waiting-for-you`: which threads need a person.

Two small parts T3's own code calls stay in `packages/client-runtime`: `state/closedQuestion.ts` and
`state/mobileSpaceRows.ts`. The rules are in `apps/tscode-docs/docs/maintainer/`.
