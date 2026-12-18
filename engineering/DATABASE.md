# Persistence and migrations

[Device schema](../contracts/device.sql) and [server schema](../contracts/server.sql) are independent SQLite baselines. Apply each to its own new database. Never run initial DDL against an existing library. Enable foreign keys on every connection. Version 1 is the proposed initial schema.

## Device transactions

Generate opaque IDs locally. One save has a stable random save_key for all retries. Within BEGIN IMMEDIATE insert a decision, one or two captures, at least one validated excerpt per side, then optional collection membership. Validate side counts, matching release URLs, UTC timestamps and reviewed code mode before commit. A retry of the same key opens the existing record. An explicit new revision has its own key and prior_id.

Only title, private note and membership are editable. Changing question, source, finding or scope creates a linked revision. Verify this at the command boundary. Deleting a decision cascades to notes, captures, membership and evidence. Deleting a project or older revision leaves independent decisions intact. Copy all required evidence into every new revision.

Search a bounded local collection using escaped LIKE predicates and bound parameters on title and excerpt. Match by major using EXISTS. Sort by saved_at then ID. Index only after profiling. Set an initial 50 MB user-visible library budget. Reject new writes with a clear message instead of evicting explicit saves.

## Server storage

Map immutable snapshot IDs to digest-verified artifacts. The section table carries original URLs and headings. Chunk references are composite keys scoped to the snapshot. Embedding and posting files live outside SQLite and are referenced by validated artifact keys. Never allow a client to choose a filesystem path.

## Migration and erase

Take an app-private temporary backup before schema change. Apply versioned migrations transactionally and verify foreign keys and expected row counts. Remove recovery copies after a successful verification. For erase close handles, delete the app-owned database, sidecars, recovery copies, caches and pending exports, then recreate an empty store. Include platform backup settings in device review. Do not promise forensic erasure from flash media or copies a user has already shared.
