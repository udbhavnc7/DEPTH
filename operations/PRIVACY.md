# Data handling specification

| Data class | Destination | Retention and user control |
| --- | --- | --- |
| Raw error paste | Volatile inspector buffer only | Clear on dismiss, scope change or background. Never copy automatically |
| Confirmed code | Service, no generator | Request lifetime. May save the public finding |
| Ordinary query | Search service. Explain may use configured server model | No persistent request body. Opt-in local recent list, last 30 items or 30 days |
| Project name and note | Device SQLite only | Explicit edits and deletion |
| Saved evidence | Device store | Until erased or app removed. User-controlled public export |
| Aggregate timings and counts | Operator metrics | Proposed 30 days, no query text or stable device IDs |
| Review preview | Device, selected questions after consent only | Resume requires user action. No note transfer |

## User-facing disclosure

“Search sends your question and selected manual version to the DEPTH service. Explain also uses the configured answer model. Saved decisions and private notes stay on this device. When inspecting a log, only the error code you confirm is sent.”

Ordinary search can transmit secrets entered by mistake. Give it a visible warning and route log input to the dedicated inspector. Use platform controls to disable restoration of the raw paste field. Review keyboard suggestions, app-switcher previews, backups, clipboard behaviour and diagnostic SDK defaults on both devices. Device storage is app-private and is not described as separately encrypted unless verified.

## Export allowlist

Build a new object with public finding, major, date and approved public reference links. No private title by default, raw question, private note, profile, path, device identifier, hidden metadata or paste. Show the exact Markdown before opening the share sheet or copying. A copied public code block is a separate explicit action.

An example handoff appears in [the export fixture](../contracts/examples/HANDOFF.md). Disable third-party crash collection until canary testing proves safe handling. Revisit disclosure and retention before any hosted model, telemetry or team feature.
