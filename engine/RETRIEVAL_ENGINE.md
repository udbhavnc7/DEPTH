# Retrieval pipeline

## Build once per immutable snapshot

Import allowlisted, versioned English HTML from an approved snapshot of the PostgreSQL manual. Retain the source notice, date, origin, page digest and import permissions. Prefer a versioned documentation distribution with local parsing. Never fetch arbitrary links supplied in a question. Reject redirects outside the approved manual origin or major and limit bytes, decompression and nesting.

1. Retain headings, breadcrumbs, ordered steps, code blocks, syntax and table row headers. Drop navigation, scripts, hidden controls and unrelated page footer text.
2. Produce one logical unit per section or table group. Include column names when splitting error code rows. Index exact SQLSTATE values and associated conditions together.
3. Target 220 to 320 embedding tokens per passage initially. Split prose at paragraph boundaries with at most one overlapping sentence. Reserve heading space. Keep short syntax blocks whole. For long blocks store a full source record and labelled contiguous line ranges. Mark fragments incomplete. Never infer that a fragment is a full runnable example.
4. Derive chunk IDs from the snapshot, source path, section anchor, ordinal and canonical digest. Deduplicate identical boilerplate within one scope while retaining aliases. Never merge chunks across releases.
5. Emit term postings, document lengths, an aligned vector matrix and reviewed predicate fixtures. Verify row counts, digests, source URL membership and retrieval canaries before publication.

## Query plan

Resolve scope first. SQLSTATE mode uses a direct row lookup. General queries preserve identifiers and natural language. Retrieve the first 50 lexical and 50 dense candidates as development defaults. Fuse, deduplicate by chunk ID, validate source ranges and return up to the requested limit. A result with no credible evidence remains a search suggestion and cannot become a factual finding.

## Degradation

Log only public configuration, stage and reason counters. A damaged artifact is quarantined. Dense failure permits a labelled keyword fallback. No fallback ever crosses scope. See [version rules](VERSIONING.md), [BM25](BM25.md), [dense search](VECTOR_SEARCH.md) and [fusion](RANK_FUSION.md).
