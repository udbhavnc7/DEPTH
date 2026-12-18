# Offline packs and new catalogs

Feature PRD 09 · R2, R3

## Carry a selected manual chapter

A developer with an unreliable connection wants local keyword search over one release and chapter.

## Interaction contract

Offer size and release before download. Verify a signed manifest and content digest, stage data separately, then atomically switch. Keep an old valid pack until replacement succeeds. Use local literal lookup with a clearly labelled scope.

## Required behaviour

- **F37 · Chapter download** (R2) · Interrupt replacement halfway. Old verified pack still opens.
- **F38 · Local keyword mode** (R2) · Search downloaded chapter offline. Local scope is visible and no provider request occurs.
- **F39 · Catalog expansion** (R3) · Select an unapproved catalog. It stays unavailable until independent gates pass.

## Exceptions and boundaries

No offline semantic or generated claims. Interrupted downloads leave the previous pack usable. Unsupported products have no search action. New catalogs require licensing, parser tests and their own judged set.

## Pilot evidence

Test storage pressure, tampered manifests, removable packs and the rate at which a user mistakes local search for full coverage.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
