# Repository conventions

The delivered directory is the planning root. Add the following implementation paths alongside its existing folders. These paths describe future code.

| Path | Owner and boundary |
| --- | --- |
| apps/mobile/src | React routes, presentation and accessibility tests |
| apps/mobile/src-tauri | Native commands, capabilities, platform adapters and device storage |
| crates/protocol | Serde DTOs, invariant checks and schema drift tests |
| crates/ingest | Allowed HTML parsing, section mapping and manifest builder |
| crates/index | Immutable posting lists, vectors, checked artifact loader |
| crates/retrieval | Scope handles, ranking runner, cancellation and timings |
| crates/lua-host | Restricted runtime and validated batch interface |
| crates/answer | Context budgets, citation verifier and model adapter |
| services/api | Public Axum router only |
| tools/operator | Private indexing, release evaluation and rollback CLI |
| policies/lua | Versioned trusted modules and deterministic fixtures |
| tests/e2e | Cross-layer and device scenarios |
| var | Ignored raw pages, models, index binaries and local databases |
| contracts | Checked-in interface, SQL and example payloads |
| research | Evaluation protocol, safe starter fixtures and report format |

Use separate targets for mobile and server. Keep model bundles, credentials, private logs and benchmark holdout judgments out of public commits. Write paths relative to the repository root. Choose explicit migration files after the first baseline schema.
