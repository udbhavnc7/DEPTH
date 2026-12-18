# Configuration reference

Define typed configuration in Rust and validate all required values at startup. These names are proposed contracts for the future build. Values in examples are placeholders. Only explicitly public configuration may reach the client bundle.

| Variable | Location | Initial value or requirement |
| --- | --- | --- |
| DEPTH_API_ORIGIN | Native client build | Approved HTTPS origin, no path or credentials |
| DEPTH_BUILD_CHANNEL | Native client build | development, staging or production |
| DEPTH_CATALOG_ROOT | Service and operator | Absolute read-only artifact root for service |
| DEPTH_METADATA_DB | Service and operator | SQLite file separate from device DB |
| DEPTH_POLICY_DIGEST | Service | Approved lowercase SHA-256 of bundled modules |
| DEPTH_MODEL_DIR | Service | Verified local encoder artifacts |
| DEPTH_WORKERS | Service | 2 for initial profiling |
| DEPTH_QUEUE_LIMIT | Service | 8 pending searches |
| DEPTH_GENERATION | Service | disabled or ollama |
| DEPTH_OLLAMA_ORIGIN | Service | Explicit private origin, required only when enabled |
| DEPTH_GENERATOR_REV | Service | Immutable approved model ID when enabled |
| DEPTH_OPERATOR_TOKEN | Private operator listener | Secret manager value, no default and no public exposure |
| DEPTH_LOG_LEVEL | Service | info, no production body logging |

Reject a development origin in release builds. No frontend environment variable contains a credential. Ensure an absent optional provider leaves search healthy. Record hashes of non-secret configuration in reports and never dump the complete environment.
