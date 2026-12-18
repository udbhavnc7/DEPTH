# Deployment and rollback

## First public topology

One HTTPS entry point fronts a CPU-backed Axum service. The service mounts a verified read-only artifact directory with encoder, policies, immutable index generations and metadata. A private operator process stages new generations. The optional model adapter can be moved to a separate private host if measurements justify it. Never expose the private model service or evaluation route publicly.

## Release sequence

1. Build and verify the approved corpus offline. Store a manifest with digests, capture dates, notices, dimensions and rules. Retain the last known good edition.
2. Deploy a backwards-compatible service to staging. Exercise the API fixtures plus real selected manual sections. Inspect health, coverage, cancellation and no-provider behaviour.
3. Run the development suite and sealed release evaluation. Pause for wrong-scope results, privacy leaks or unsupported defaults. Archive failures alongside valid results.
4. Check store size reports, device tasks, privacy disclosures, licence notices and accessibility before signing. Deploy the compatible service before rolling out clients.
5. Release to internal testers and then staged groups. Compare failure counts, available snapshots and p95 timings with baseline. Expand only after review.

## Failure playbook

| Condition | Immediate action | Recovery proof |
| --- | --- | --- |
| Wrong release or broken link | Quarantine generation, restore known-good manifest | Replay both scope canaries and audit links |
| Model regression | Disable generation | Source-only mode remains usable |
| Saturation | Limit concurrency and expensive explanations | Request failure rate and p95 return to baseline |
| Client issue | Halt rollout and preserve backward API support | Verify corrected build on affected devices |
| Suspected privacy incident | Stop affected collection path and isolate restricted evidence | Confirm scope, repair controls and follow applicable incident procedures |

Release logs should store anonymised operational summaries only. Restore testing must prove that saved local captures remain readable after the service rolls back. A store rollout cannot immediately replace installed clients.
