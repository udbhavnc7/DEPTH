# Retrieval Lab and catalog

Feature PRD 06 · R1

## Explain why a passage won

A developer wants to see why a keyword result beat a similar paragraph with different syntax.

## Interaction contract

On demand, expand Why this result. Show lexical rank, semantic rank, contributions, fused rank, algorithm revision and measured times. Anchor each number to the matching hit. A catalog sheet shows indexed scope and release date. The operator CLI owns rebuilds and benchmarks.

## Required behaviour

- **F26 · Rank trace** (R1) · Open Lab with a missing dense rank. Dense contribution is zero and fused total is reproducible.
- **F27 · Manual catalog** (R1) · Fetch a catalog with a stale release. User sees coverage, date and warning before use.
- **F28 · Benchmark report** (R1) · Run the frozen release evaluation twice. Input revisions and per-query rankings agree under the repeatability policy.

## Exceptions and boundaries

Missing rank displays a dash and contributes zero. If a retriever timed out, label the remaining method. Never present relevance as certainty or expose prompts or hidden reasoning.

## Pilot evidence

Verify the UI against a hand-calculated fixture. Ask whether a participant can identify the winning method and a fallback.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
