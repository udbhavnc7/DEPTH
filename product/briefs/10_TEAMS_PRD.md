# Teams and editor access

Feature PRD 10 · R3

## Share a public finding safely

A lead wants a team reference with a stable source link while keeping private notes private.

## Interaction contract

Start with manual export. A later service can publish selected public findings to a role-scoped space. Editor integration should send only a selected identifier and explicitly selected release. Manifest hints are parsed on-device.

## Required behaviour

- **F40 · Team collection** (R3) · Remove a member and retry retrieval. Access fails even with a previously known record ID.
- **F41 · Editor companion** (R3) · Preview an editor request. Only selected text and scope are included.
- **F42 · Manifest hints** (R3) · Open a manifest with ambiguous constraints. Local suggestions require confirmation and file contents stay local.
- **F43 · Multi-product profile** (R3) · Switch product inside one project. Only that product's allowed version list applies.

## Exceptions and boundaries

Before a pilot, specify membership, consent, audit retention, deletion, revocation and cross-tenant isolation. No background repository scanning, private source upload or write access.

## Pilot evidence

Run denied-access tests for every object and role. Do not ship the team service on the anonymous R1 API.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
