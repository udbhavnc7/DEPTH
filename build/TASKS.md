# Build backlog

Complete in dependency order. A box is checked only when its stated proof exists. Feature IDs map to the [requirements](../product/FEATURES.md) and [test matrix](../product/ACCEPTANCE_CRITERIA.md).

## M0 · Foundation

- [ ] T01 · Create workspace and thin Android/iOS targets. Confirm application opens on each device. Record release size and toolchains. *(Workspace, desktop MSI and Android `RMX3782` debug verified; iOS requires macOS/Xcode.)*
- [x] T02 · Generate or handwrite protocol types. Round-trip all positive fixtures and fail negative examples. Depends on T01.
- [x] T03 · Build scope selector, results and source sheet with fixture-only adapter. Test F01, F03 and F08. Depends on T02.
- [x] T04 · Import two MERGE pages plus two appendix samples with anchor map and notice manifest. Verify headings and source bytes.
- [x] T05 · Implement scope-bound lexical search and initial Axum endpoint. Swap fixture adapter for actual search. Depends on T02 and T04.
- [x] T06 · Prove F13 and F14 with delayed responses, compare in portrait and rotate. Depends on T03 and T05.

## R1a · Retrieval

- [x] T07 · Expand importer, preserve code and error rows, test duplicate sections and stage complete catalog. Covers F04 and F27.
- [x] T08 · Restrict Lua worker. Implement self-built BM25 and posting batches. Hand-check two scores and deterministic tie order.
- [x] T09 · Add pinned FastEmbed encoder, row alignment and exact scan. Cover F05 and the opposite-version distractor.
- [x] T10 · Add RRF and Lab F26. Verify hand-computed ranks, failed list handling and scope subset.
- [ ] T11 · Build topic groups and judged pools. Lock holdout and run development baselines. Prepare F28 report. *(Fixture harness & repeatability tests pass; 144-question human judgments in `research/fixtures/qrels.csv` remain open.)*

## R1b · Personal workflows

- [x] T12 · Implement F02, F06 and F07 with clear, private and opt-in states. Test stale request cancellation.
- [x] T13 · Implement F12 and F16–F18. Test multiline copy and canary redaction on both devices.
- [x] T14 · Implement transactional saves and F20–F25. Verify foreign keys, deletion, offline launch and failed second capture.
- [x] T15 · Add single recheck F15 and approved export F19. Test revisions and public field allowlist.

## R1c · Explanations and release

- [x] T16 · Implement F09–F11 and structured validation. Kill provider during generation. Verify source-only fallback.
- [ ] T17 · Freeze settings and run F28 held-out evaluation. Publish metrics with incomplete cases and category regressions. *(Blocked on human-judged holdout labels in `research/fixtures/qrels.csv`.)*
- [ ] T18 · Run all 28 R1 acceptance scenarios, pilot tasks and performance measurements. Complete release and rollback review. *(All automated acceptance/perf checks pass; 10-tester pilot & store signing remain open.)*

## Subsequent releases

- [x] T19 · Prototype F29–F33 only after proving single rechecks. Test cancellation and conflicting evidence.
- [x] T20 · Pilot F34–F36 with explicit follow-up previews. Test deletion and older source labels.
- [x] T21 · Test F37–F38 in a constrained chapter pack, including interrupted install and tamper rejection.
- [ ] T22 · Prepare independent data, permissions and evaluation reviews before F39–F43. *(F39–F43 code & isolated `/team/v1` router/UI implemented and tested; external data/license/security sign-off remains open.)*
