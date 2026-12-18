# Vision and positioning

A search session ends when a developer has enough evidence to make a decision. A decision's useful life often extends to the next dependency upgrade. DEPTH keeps those two moments connected.

## Who benefits

| Person | Moment | Current cost | What counts as a win |
| --- | --- | --- | --- |
| Maintainer | Reading a PR on a phone | Has to check whether the proposed syntax matches production | Copy a release-specific reason into review |
| Student | Sees a SQLSTATE in a lab | Cannot separate the condition from guesses about its cause | Read a short explanation and the actual definition |
| On-call engineer | Reviewing a message with customer details | Risks copying sensitive context into search | Look up the code with the rest staying on-device |
| Team lead | Planning an upgrade | Old decisions are scattered across messages | Review changed evidence and assign follow-up outside DEPTH |

## Positioning to test

Show one real question in two versions. Ask participants to resolve it with their existing tools and with DEPTH, alternating the order. Compare completion, wrong-version errors, time to evidence and whether they can explain the answer. A cleaner design is valuable only if these tasks work.

## Why mobile

Start with moments away from the editor. Support one-hand use, text selection, large type, copy, offline reading and short sessions. Leave large query plans, full benchmark tables and corpus operations in the operator CLI or report. A phone must be able to inspect why a result won without exposing maintenance controls.

## Sustainable scope

Keep search, citations, version lock and personal saves available without registration. Investigate paid shared reviews and managed private catalogs only after repeated personal use. Never gate the source behind payment. Price and demand are unvalidated. Estimate operating cost per 100 completed tasks by separating CPU search, optional generation, storage and transfer.
