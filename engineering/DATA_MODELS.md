# Data model and identity

| Object | Identity | Invariant |
| --- | --- | --- |
| Profile | Local project ID | Its major is a preference. Each query has an explicit scope |
| Scope | Product, major and snapshot | Immutable for a request, result and saved capture |
| Section | Snapshot and section ID | One canonical allowed URL with optional stable anchor |
| Chunk | Snapshot and chunk ID | Canonical text hash, heading path, token length and vector row |
| Hit | Query response and chunk | One-based rank, matching evidence and optional trace |
| Evidence pack | Scope, ordered chunk IDs, retrieval configuration and index revision | Immutable within a generation request |
| Claim | One displayed sentence and one or more evidence IDs | IDs resolve inside this response |
| Finding | Reviewed predicate, value and evidence | Eligible for deterministic comparison only |
| Decision | Device ID and stable save key | One chosen question, one or two captures and optional predecessor |
| Collection | Device ID | Many-to-many links without copying decisions |
| Review row (R2) | Run ID and original capture | Machine result and human disposition are separate |

## Serialisation

Use UTC RFC 3339 for timestamps and lower-case hexadecimal SHA-256 for content digests. A canonical chunk is NFC text with LF line endings, preserved code indentation and a fixed parser revision. Offsets are half-open UTF-8 byte ranges into that exact canonical chunk. The server extracts the range. The UI renders the already extracted string and never indexes UTF-16 with byte counts.

## Save semantics

A saved finding contains the public supported summary or a manually chosen public excerpt. Do not persist an unverified model response. When multiple claims are collapsed into a save, store a single selected finding with its associated evidence per side. Future multi-claim saves need a claim-to-evidence join table. Persist no diagnostic log body or generated query trace on device.
