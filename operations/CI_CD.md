# Continuous integration and delivery

## Planning repository

Run the packaged checker on changes to documents, examples and schemas. Review what changed in the feature register, user acceptance tests and version rules together. A green package check does not imply a working app.

## Implementation pipeline

| Stage | Trigger | Required work |
| --- | --- | --- |
| Static checks | Pull request | Format, lint, strict TypeScript, Cargo checks, pinned dependencies and licence inventory |
| Tests | Pull request | Rust, Lua and component tests, SQLite upgrade, contract and no-network fixture suite |
| Mobile smoke | Merge | Android emulator and macOS iOS simulator builds, keyboard and offline tests |
| Corpus validation | Proposed snapshot | Source manifests, permitted origins, verified row counts, two-version canary, broken anchors |
| Research | Frozen candidate | Operator runs approved eval against sealed judgments. Archive read-only results |
| Release | Approved tag | Reproducible mobile builds, signing in protected jobs, device report, staged rollout |

Untrusted contributions must never receive signing credentials, operator secrets or write access to the release catalog. Pin external workflow dependencies. Separate staging and production signing. Never publish automatically from a pull request.

Retain build hashes, dependency inventory, notices, size reports, source coverage and fallback status. Require explicit approval for public distribution. A failed snapshot check cannot be bypassed by a successful mobile build.
