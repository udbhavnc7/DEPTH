# Backend responsibilities

## Service composition

The public router exposes catalog, search and ask. The private operator listener exposes evaluation only. Both depend on a read-only catalog registry. Use strongly typed input at the HTTP boundary and explicit error mapping. Run CPU work in a bounded worker pool, separate from asynchronous request handling. Do not hold SQLite transactions across model calls.

## Starting limits to profile

Use a 4 KiB request body cap and a 512-character trimmed question. Return at most ten hits. Start with two CPU jobs per small host and a queue of eight. Set a two-second search timeout and a separate twelve-second generation deadline. Reject excess work with Retry-After. Tune after measuring saturation, CPU and error rates.

## Branch handling

- SQLSTATE requests require one code. Resolve a matching row in the selected appendix. A missing code returns insufficient evidence. Do not send an error lookup to a model.
- General requests run both rankers. A failed embedding model permits labelled lexical-only results. Loss of the lexical path permits labelled semantic results only for conceptual questions. Identifier and code-specific claims require matching text.
- When sources are weak, return a safe outcome and actionable suggestions. A provider outage is independent from the search availability indicator.
- No query text in exceptions, paths or metrics. Generate random request IDs unrelated to people. Development traces use synthetic questions only.

## Operations

At startup validate schemas, artifact digests, index dimensions, embedding revision and release IDs. Skip damaged snapshots and report coverage. A missing generator leaves search available. Readiness requires at least one complete searchable snapshot. Require both for initial launch. Use a private readiness probe, isolated from the public query contract.
