# Screen and navigation specification

The route names are logical identifiers. Do not place questions, pasted input, source text or secrets in URLs. Only local opaque IDs may be used for navigation. Back dismisses the uppermost overlay, then returns to the previous route, restoring selection and scroll.

| Route | Initial content in order | Primary action | Exceptional state |
| --- | --- | --- | --- |
| start | Product, release, skip profile | Use selected version | Offline on first launch offers local help and retry |
| search | Profile pill, input, Inspect error, saved shortcut | Submit | Cancel on scope change, preserve editable question |
| scope | Profiles, allowed versions, temporary override | Apply | Ambiguous text requires explicit choice |
| results | Scope, question, matches, Explain, Compare | Open evidence | No evidence offers exact-token tips |
| explanation | Release, sentence references, evidence list | Tap a reference | Unverified output is withheld |
| evidence | Breadcrumb, capture date, highlighted excerpt, link | Save or open official source | Offline disables remote open with a reason |
| compare | Question, two version headers, judgments, two sources | Save both | One failure keeps the other visible |
| inspect | Local-only paste, candidates, preview | Confirm code | No candidate prompts manual entry |
| lab | Ranked rows, method chips, per-stage timing | Expand one row | Missing retriever has an explicit state |
| library | Local input, scope filters, saved list | Open | Empty shows how to save |
| decision | Title, finding, captured evidence, private note | Recheck | Old snapshot remains readable |
| export | Read-only public Markdown preview | Copy or open platform share | Cancel leaves item unchanged |
| projects | Name, product and release per row | Switch or add | Deletion leaves saves unassigned |
| catalog | Snapshot date, coverage, status | Choose available release | Retired release is read-only |
| settings | Theme, history, storage, privacy | Manage data | Erase requires explicit confirmation |
| review (R2) | Target, selected questions, progress, statuses | Start or resume | Failed rows remain in checklist |

## Small-screen layout

At 390 by 844, reserve top inset, a 48-unit heading, release control and question. Put the first evidence title above the fold. On screens below 360, use separate header and action rows. At 720 CSS pixels and above use two columns for Compare and optional master-detail for Library. Base this decision on available width after scaling. Long product names wrap before the release badge disappears.

## Accessibility test

Test TalkBack and VoiceOver with the same journey. Announce result counts once, read the release before the verdict, move focus to the relevant passage on open and restore the invoking reference on close. Provide labelled alternatives to swipe, long press and colour. Keep the keyboard from covering the confirm action.
