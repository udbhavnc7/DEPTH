# Error lookup and handoff

Feature PRD 04 · R1

## Read an error without sharing the log

A teammate pastes a multi-line message containing a unique constraint failure and private details.

## Interaction contract

Process at most 8 KiB in volatile memory. Recognise SQLSTATE-prefixed codes and standalone code-only input. Show candidates and ask which code to inspect. Preview the exact outgoing value. Look up the appendix first. Let users copy a finding and a source link after preview.

## Required behaviour

- **F16 · SQLSTATE extraction** (R1) · Paste a fake log with code 23505 and a unique marker. Only the selected code and public scope leave the device.
- **F17 · Candidate chooser** (R1) · Paste two prefixed codes. No request until one candidate is confirmed.
- **F18 · Condition card** (R1) · Look up 23505. Show unique_violation with appendix proof and no invented root cause.
- **F19 · Markdown handoff** (R1) · Preview an export with a private note and project label. Neither value nor raw input appears in the output.

## Exceptions and boundaries

Unknown code gives no match. Multiple candidates never auto-submit. Discard raw input on dismissal, leaving foreground or switching project. If secure local processing fails, accept manual code entry only.

## Pilot evidence

Use synthetic canaries to check network requests, logs, caches and exports. A useful result distinguishes the condition from the unknown cause.

[Feature register](../FEATURES.md) · [Acceptance matrix](../ACCEPTANCE_CRITERIA.md)
