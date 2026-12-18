# Exact semantic search

Start with a float32 matrix and an explicit per-snapshot row map. Rust owns buffers and search. Lua sees compact hit IDs and ranks. A global nearest-neighbour query followed by a version filter would allow unrelated releases to consume the candidate budget and is prohibited.

## Build and query

1. Record model identity, tokenizer, pooling, preprocessing, revision and dimension. Reject a mismatch before scoring.
2. Encode passage heading and text in deterministic batches. L2-normalise each vector, rejecting zero or non-finite outputs. Persist matrix, row map and their digests as a matched set.
3. Encode the confirmed query with the same pinned model and its documented query format. Normalise once. Scan the selected matrix by dot product, keeping the K largest scores. Break equal scores by ascending chunk ID.
4. Validate every returned ordinal and lookup against the selected snapshot. Return original ranks to the fusion worker. Do not compare a raw cosine value directly with a lexical score.

## Tests

With unit query (1,0) and rows (1,0), (0,1), (-1,0), scores must be 1, 0 and -1. Reject an extra dimension and zero vectors. Place a perfect vector in the other release and assert that it is never scanned. Under a saturated queue, measure fallback frequency separately from search quality.

Approximate search is a later experiment only if exact scans miss budget. Measure recall loss against exact neighbors under the same filter and build revision. Do not claim gains from changing corpus coverage.
