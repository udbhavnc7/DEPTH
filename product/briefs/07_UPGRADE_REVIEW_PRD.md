# Upgrade Review

Feature PRD 07 · R2

## Revisit decisions in a controlled batch

A developer chooses a collection of decisions from release 16 and wants to prioritise checks for 17.

## Interaction contract

Preview up to ten selected questions. Pin one target snapshot, send no private notes and process two rows concurrently. Persist progress locally after each completion. Resume only after user action. Export unresolved rows first.

## Required behaviour

- **F29 · Batch preview** (R2) · Select eleven rows. User must narrow to ten before confirming a run.
- **F30 · Review queue** (R2) · Review matching, contradictory and missing cases. Each receives the appropriate evidence label.
- **F31 · Pause and resume** (R2) · Kill the client after two results and reopen. Completed rows stay complete and no upload starts automatically.
- **F32 · Upgrade checklist** (R2) · Mark two rows reviewed and export. Open rows come first and failures remain visible.
- **F33 · Change inbox** (R2) · Refresh metadata for saved scopes. Only local affected items appear and no question is sent.

## Exceptions and boundaries

Cancel stops new rows and drops late responses. A retired snapshot pauses remaining work. Restart against a new snapshot as a linked run. Leaving the screen never silently changes a project.

## Pilot evidence

Measure false capability-change verdicts, resumed row duplication, review completion and the proportion of unclear rows resolved manually.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
