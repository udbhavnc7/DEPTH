# Implementation conventions

## Shared rules

Treat IDs as opaque strings and releases as validated major strings. All timestamps are UTC on the wire. Keep business rules out of display components. Validate at every trust boundary. Preserve fragments and tokens without lossy formatting. Never log raw questions, pasted messages, notes or model prompts.

## Rust

Prefer typed errors with a stable public mapping. Use newtypes for SnapshotId, ChunkId and RequestId. Avoid unchecked indexing and panics on external data. Bound blocking work, honour cancellation and return typed degradation. Own the immutable snapshot handle for the entire query. Test malformed UTF-8 boundaries and foreign candidates.

## Lua

Keep modules pure and small. Accept batches with primitive fields only. Sort ties explicitly and avoid depending on unordered table iteration. Use one-based ranks everywhere. Do not rely on OS time, randomness, global mutation, dynamic loading or remote packages. Keep policy checksums in experiment metadata.

## React and TypeScript

Use a discriminated union for idle, loading, results, insufficient, unavailable and partial comparison. Keep focus and live-region behaviour under test. Model every privileged command as an explicit typed operation. Never render raw HTML from a manual or model. UI-side validation is for feedback, with independent checks in Rust.

## Review checklist

Each change records feature ID, affected trust boundary, failure behaviour, test commands and observed results. Changes to storage need migration and rollback tests. Changes to rankings require fixtures and a benchmark note. Changes to motion require reduced-motion evidence.
