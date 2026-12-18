# Saved decisions and offline library

Feature PRD 05 · R1

## Keep a small, useful record

A commuter wants to reopen the version decision with its proof in airplane mode and later add a private note.

## Interaction contract

Save a title, reviewed question, finding and cited excerpts in one transaction. Collections group decisions without duplicating passages. Search saved titles and excerpts locally. Offline displays captured dates and a separate action to recheck when online.

## Required behaviour

- **F20 · Save a pair** (R1) · Fail the second evidence insert. Entire transaction rolls back with a recoverable message.
- **F21 · Collections** (R1) · Remove it from one of two collections. The other membership and record survive.
- **F22 · Private notes** (R1) · Add and edit a note then run recheck. Note stays on-device and is absent from the request.
- **F23 · Offline search** (R1) · Restart offline and filter by title and version. Saved passage opens with source date and no network requirement.
- **F24 · Freshness indicator** (R1) · Refresh the catalog with a newer snapshot. Original quote stays unchanged and a recheck action appears.
- **F25 · Erase local data** (R1) · Clear recents then erase the entire library with confirmation. Recents clear separately and erase removes all local records.

## Exceptions and boundaries

Show storage limits before writing. Roll back partial saves. If a manual changes, keep the saved copy and mark the available revision. Clearing history never deletes a saved decision.

## Pilot evidence

Measure offline open success after process restart, deletion completeness and the fraction of saved decisions reused during a pilot.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
