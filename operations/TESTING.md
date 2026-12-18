# Verification plan

Use the [43-scenario matrix](../product/ACCEPTANCE_CRITERIA.md) as the user-level contract. Test the early foundation on real devices before completing later UI polish.

| Layer | Tests | Evidence to retain |
| --- | --- | --- |
| Unit | BM25, RRF, ties, UTF-8 byte ranges, policy subset, code extraction and conflict handling | Deterministic golden fixture results |
| Property | Arbitrary valid scope never yields a hit from another scope. Invalid text cannot enter SQLSTATE mode | Seeded cases and reduced failure sample |
| Contract | Reject unknown fields, malformed snapshots, unrelated references and inconsistent status | Schema report and invariant checks |
| Integration | Ingest mini corpus, build index, switch release, simulate embedding and model failure | Reproducible trace without user input |
| Persistence | Duplicate save, incomplete pair, storage full, project deletion, erase and rollback | Foreign-key check and migration report |
| Browser | Small-screen focus, selection, loading, dark mode, 200% text, local filtering | Screenshots and automated checks |
| Device | Physical keyboard and IME, screen readers, share, offline restart, background clearing, back gestures | Android and iOS checklists signed by tester |
| Evaluation | Fixed judgments and identical scope across systems | Per-method scorecards with error examples |

## High-risk regressions

1. Hold a 16 response open, switch to 17, deliver late reply. Assert no 16 heading or reference in the live panel.
2. Inject a cross-snapshot ID into a Lua result. Rust rejects the entire affected result.
3. Return valid prose with an invented citation. Only verified search excerpts survive.
4. Force an insert failure after the first side. Assert no partial decision and allow retry.
5. Paste a synthetic canary beside two codes. Verify UI preview, capture the outgoing request in a test harness and inspect app-owned storage and diagnostic logs.
6. Deny the model, then the network. Verify source-only online mode and saved-only offline mode separately.
7. At maximum type size, open the second reference using screen reader navigation. Confirm return focus and correct scope.

The included checker covers document and fixture integrity. It cannot execute a future application or replace device testing.
