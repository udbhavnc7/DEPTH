# Search and project context

Feature PRD 01 · R1

## Start with the real environment

Mira reviews a query on her phone. Her project is pinned to 16, but the question mentions 17. She wants to try 17 without changing production.

## Interaction contract

Search is the home screen. Offer Continue with 16, Use 17 once or Cancel. A one-time override stays visible through results and sharing. Scope includes product, release and snapshot. A change increments a request generation and clears all prior live results.

## Required behaviour

- **F01 · Quick start** (R1) · Fresh install, pick 16 and search. Results identify PostgreSQL 16 and no account screen appears.
- **F02 · Project profiles** (R1) · Switch from 16 to 17 with a pending request. Only 17 can populate the new screen.
- **F03 · Version conflict** (R1) · Type a 17 question with 16 active. A scope choice appears before transmission and the saved profile stays on 16.
- **F04 · Identifier lookup** (R1) · Search max_connections. The correct heading is in the first five and the identifier is intact.
- **F05 · Concept search** (R1) · Ask how many clients may connect simultaneously. The judged connections passage appears in the first ten.
- **F06 · Recent searches** (R1) · Opt in and reopen a query after a catalog update. Show the previous release and request the new snapshot explicitly.
- **F07 · Private session** (R1) · Search with history on and private mode active. No new history row or persisted query cache exists.

## Exceptions and boundaries

A typed reference to both releases suggests Compare. A malformed or unsupported major cannot silently resolve to the latest. No question is sent on keystroke.

## Pilot evidence

Measure time to first correct source and frequency of corrected scopes. Observe whether a tester can tell the active version before pressing Search.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
