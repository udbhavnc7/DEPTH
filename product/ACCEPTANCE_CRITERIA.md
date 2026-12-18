# Acceptance criteria

Treat each row as an executable scenario specification. Run R1 on both platforms unless an operator action is named. Future tests become mandatory only for the relevant release.

| Test | Stage | Given or when | Required outcome |
| --- | --- | --- | --- |
| AT-F01 | R1 | Fresh install, pick 16 and search | Results identify PostgreSQL 16 and no account screen appears |
| AT-F02 | R1 | Switch from 16 to 17 with a pending request | Only 17 can populate the new screen |
| AT-F03 | R1 | Type a 17 question with 16 active | A scope choice appears before transmission and the saved profile stays on 16 |
| AT-F04 | R1 | Search max_connections | The correct heading is in the first five and the identifier is intact |
| AT-F05 | R1 | Ask how many clients may connect simultaneously | The judged connections passage appears in the first ten |
| AT-F06 | R1 | Opt in and reopen a query after a catalog update | Show the previous release and request the new snapshot explicitly |
| AT-F07 | R1 | Search with history on and private mode active | No new history row or persisted query cache exists |
| AT-F08 | R1 | Open reference two and return | Exact paragraph is highlighted and scroll position restores |
| AT-F09 | R1 | Use Explain with valid evidence | Each factual sentence opens a selected passage from the same snapshot |
| AT-F10 | R1 | Simulate provider timeout | Passages remain and no partial model prose appears |
| AT-F11 | R1 | Ask for the actual max_connections on my server | A limitation is stated and no actual value is asserted |
| AT-F12 | R1 | Copy an indented SQL block | Clipboard preserves text and whitespace and nothing executes |
| AT-F13 | R1 | Compare both full answers | 16 excludes it and 17 supports it with separate citations |
| AT-F14 | R1 | Force a timeout on 17 | 16 remains visible and no change verdict is shown |
| AT-F15 | R1 | Recheck a save against a different snapshot | Source record remains intact and a new linked revision can be saved |
| AT-F16 | R1 | Paste a fake log with code 23505 and a unique marker | Only the selected code and public scope leave the device |
| AT-F17 | R1 | Paste two prefixed codes | No request until one candidate is confirmed |
| AT-F18 | R1 | Look up 23505 | Show unique_violation with appendix proof and no invented root cause |
| AT-F19 | R1 | Preview an export with a private note and project label | Neither value nor raw input appears in the output |
| AT-F20 | R1 | Fail the second evidence insert | Entire transaction rolls back with a recoverable message |
| AT-F21 | R1 | Remove it from one of two collections | The other membership and record survive |
| AT-F22 | R1 | Add and edit a note then run recheck | Note stays on-device and is absent from the request |
| AT-F23 | R1 | Restart offline and filter by title and version | Saved passage opens with source date and no network requirement |
| AT-F24 | R1 | Refresh the catalog with a newer snapshot | Original quote stays unchanged and a recheck action appears |
| AT-F25 | R1 | Clear recents then erase the entire library with confirmation | Recents clear separately and erase removes all local records |
| AT-F26 | R1 | Open Lab with a missing dense rank | Dense contribution is zero and fused total is reproducible |
| AT-F27 | R1 | Fetch a catalog with a stale release | User sees coverage, date and warning before use |
| AT-F28 | R1 | Run the frozen release evaluation twice | Input revisions and per-query rankings agree under the repeatability policy |
| AT-F29 | R2 | Select eleven rows | User must narrow to ten before confirming a run |
| AT-F30 | R2 | Review matching, contradictory and missing cases | Each receives the appropriate evidence label |
| AT-F31 | R2 | Kill the client after two results and reopen | Completed rows stay complete and no upload starts automatically |
| AT-F32 | R2 | Mark two rows reviewed and export | Open rows come first and failures remain visible |
| AT-F33 | R2 | Refresh metadata for saved scopes | Only local affected items appear and no question is sent |
| AT-F34 | R2 | Attach two decisions then reorder them | Order persists locally with the source links intact |
| AT-F35 | R2 | Draft a follow-up from one source | Only the confirmed question is submitted |
| AT-F36 | R2 | Reveal an older card | It shows the source and newer-snapshot status |
| AT-F37 | R2 | Interrupt replacement halfway | Old verified pack still opens |
| AT-F38 | R2 | Search downloaded chapter offline | Local scope is visible and no provider request occurs |
| AT-F39 | R3 | Select an unapproved catalog | It stays unavailable until independent gates pass |
| AT-F40 | R3 | Remove a member and retry retrieval | Access fails even with a previously known record ID |
| AT-F41 | R3 | Preview an editor request | Only selected text and scope are included |
| AT-F42 | R3 | Open a manifest with ambiguous constraints | Local suggestions require confirmation and file contents stay local |
| AT-F43 | R3 | Switch product inside one project | Only that product's allowed version list applies |
