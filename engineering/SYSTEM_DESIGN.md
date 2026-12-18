# System behaviour and invariants

## Query lifecycle

1. The client loads the release catalog, chooses a ready snapshot and creates a request generation. A stale snapshot needs an explicit warning. Never search a building or retired one.
2. Rust validates the body, the declared scope, version mentions, length and mode. Slot the request into a bounded CPU queue or return a retryable overload response.
3. Obtain one immutable snapshot handle containing page metadata, postings, vectors, facts, lexical statistics and model revision. Both retrieval paths receive only this handle.
4. Compute rank lists concurrently. Fuse only eligible IDs. Verify every returned chunk against the handle before resolving the original URL and exact bytes.
5. Return matches immediately on the search path. Explain performs an independent scoped retrieval and returns a self-contained answer. Never join two different ranking runs by array position.
6. Release per-query buffers on cancellation. The client checks both scope and generation before showing anything.

## Comparison rules

| Source evidence | Target evidence | Label | Permitted conclusion |
| --- | --- | --- | --- |
| Reviewed explicit support | Reviewed explicit exclusion of same predicate | Capability changed | Cite both |
| Reviewed explicit exclusion | Reviewed explicit support of same predicate | Capability changed | Cite both |
| Same reviewed value | Same reviewed value, different quote | Wording changed | Mention unchanged documented value only |
| Same reviewed value | Same canonical quote | Equivalent evidence | No broad compatibility verdict |
| Unreviewed or unmatched text | Any | Needs review | Show excerpts |
| Any | Missing, contradictory or low evidence | Insufficient evidence | Ask for clarification |
| Any | Transport or service error | Lookup failed | Retry this side |

Apply failures and conflicts first. Compare the same predicate, qualifiers and manual section concept across releases. Never use cosine similarity alone to assign an opposite verdict. R1 initial reviewed predicates are merge.returning and appendix conditions. Other queries can still show paired text.

## Upgrade job in R2

Each local run has a stable ID, source decision revisions, pinned target and consent timestamp. Each row is keyed by run and source side. Move from queued to running, then complete, unresolved, cancelled or failed. A crash marks running rows interrupted. Resume requeues interrupted rows only on request. A unique key prevents duplicate writes. Each row records review state separately. Changing the target always starts a new run.

## Capacity assumptions

For N chunks and dimension d the float32 scan needs 4Nd bytes plus metadata and allocator overhead. For an illustrative 20,000 chunks at 384 dimensions this is 30,720,000 bytes per snapshot. Plan for simultaneous indexing, duplicate generations and model memory. Benchmark resident memory and concurrent throughput before selecting a server.
