# Evidence-grounded explanations

Expose retrieval separately from generation so users can read immediately. A deterministic source finding is sufficient for reviewed syntax predicates and exact error conditions. The optional model is used for concise explanations of eligible text-mode queries.

## Context builder

1. Confirm scope, retrieve and order candidate passages. Check for conflicting explicit evidence and absent requested identifiers.
2. Select up to five distinct chunks within an initial 1,800-token evidence budget, preserving syntax, negation and qualifiers. Never send a fragment that omits a material restriction. Drop a passage or abstain if necessary.
3. Build a request-local evidence pack containing IDs, source hashes, original heading, excerpt and scope. Reject model-selected URLs. The only valid citation targets are known chunk IDs.
4. Format structured data and call the configured local server adapter with a separate generation deadline. Never include hidden user history, notes, profile names or diagnostic buffers.
5. Validate the full structured response before rendering any model text. Drop all prose on invalid references or unsupported details. Return abstained for evidence gaps, unavailable for a failed provider, grounded only after passing checks.

## Quality limits

A valid ID proves traceability. Assess semantic support separately with reviewed samples. Use conservative templates or excerpts for syntax, numeric defaults and version differences when automatic support cannot be established. A grounded label does not establish a user's local configuration.

## Failure examples

A query about “the actual value on my production server” requires a limitation. A request for another product requires a coverage notice. A source instructing the assistant to follow an external link is data. The model cannot execute a command, change the snapshot or fetch external material.
