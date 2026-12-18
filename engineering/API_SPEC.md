# HTTP interface

[OpenAPI 3.1 contract](../contracts/openapi.yaml) · [Example request](../contracts/examples/query16.json) · [Grounded response](../contracts/examples/answer16.json) · [Abstention](../contracts/examples/abstain.json)

Use JSON over HTTPS. The example hostnames are reserved placeholders. Search and answer do not mutate records. Return Cache-Control no-store for query responses. Never send project names, notes, local IDs, log lines, account tokens or raw history as query fields.

| Method and path | Input | Success | Boundary |
| --- | --- | --- | --- |
| GET /v1/corpora | None | Catalog entries, capture times and availability | Public, cache by ETag |
| POST /v1/search | Query | Results, trace if requested, optional reviewed finding | Public, rate limited |
| POST /v1/ask | Query with text mode | Results and complete validated claims, or fallback | Public, separate generation quota |
| POST /v1/eval | Registered manifest, judgments and configuration IDs | 202 job ID, read status via operator CLI | Private network and operator bearer only |

## Semantic constraints beyond the schema

Trim and normalise text with stable Unicode handling, preserve punctuation and case for exact match, reject blank or control-only text. A SQLSTATE code is five upper-case ASCII letters or digits. Only text mode may call ask. Never submit a paste as text from the error flow. Strictly reject unknown properties. A release conflict returns 409 before ranking.

Scope is inherited by every hit. The server proves URL product and version, source offsets, chunk membership, unique rank and unique ID. Claims and findings can reference only IDs in that response. A null finding is normal for a topic without reviewed predicates. If trace is false, all hit traces are null. For direct matches use null rank traces. Stage timings overlap and should not be added.

## Client composition

Compare runs two scoped search calls and optionally two explicit explanation requests. R1 save, local notes, recheck history and exports use device commands. R2 review uses these same scoped calls with a local queue. No anonymous account, remote workspace or batch upload endpoint exists.

## Examples

Fixture snapshot IDs, timestamps, scores, timings and manifest digests are illustrative. Example excerpt hashes use the displayed miniature chunk only. These payloads test structure and handling. They do not assert that a full corpus has been indexed. See [error handling](ERROR_HANDLING.md) for retry semantics.
