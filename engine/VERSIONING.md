# Version and freshness policy

Scope is the tuple product, major and immutable snapshot. A profile supplies a preferred major but never overrides a conflicting explicit question. Resolve the snapshot through the catalog. Store major as a string. PostgreSQL 16 and 17 are the only R1 values.

| Situation | Resolution |
| --- | --- |
| Missing version and no profile | Prompt before querying |
| Explicit release agrees with active one | Use selected snapshot |
| One conflicting explicit release | Ask to use once, edit text or cancel |
| Two explicit releases | Offer Compare. Send the same neutral question to each after confirmation |
| Unsupported release | Explain coverage and ask the user to choose |
| Specific patch requested | Disclose major-level coverage. Require confirmation for a major-only lookup |
| Retired snapshot | Preserve saved evidence. New search requires an available replacement |

## Publication lifecycle

Move building to ready only after manifest, source links, licence notices, checksums, row maps and canary tests pass. In one transaction mark the former ready record stale and promote the new snapshot. Keep stale data for a defined retention window, proposed 14 days. Never silently remap an existing snapshot ID. Changed model or parser creates a new immutable generation even if upstream pages are identical.

## Scope proof

Every posting, vector row, fact, citation and export reference resolves through the same pinned handle. Use a different handle for each comparison side. Include policy, model, scope and canonical query in any in-memory retrieval cache key. Avoid persistent question caches. On a mismatch discard the result, report a content-free integrity event and stop the implicated snapshot.

## Proof pair

The [16 manual](https://www.postgresql.org/docs/16/sql-merge.html) explicitly excludes RETURNING with MERGE. The [17 manual](https://www.postgresql.org/docs/17/sql-merge.html) includes the clause, and [release notes](https://www.postgresql.org/docs/17/release-17.html) document the addition. Record independent reviewed facts for each snapshot. Test with negation, paraphrases and a high-scoring passage from the other release.
