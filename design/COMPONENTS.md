# Component contracts

| Component | Required input | Output event | Important invariant |
| --- | --- | --- | --- |
| ScopePill | product, major, optional profile, temporary | chooseScope | Version always visible in large text |
| SearchComposer | text, selected scope, busy | submit or cancel | No automatic network autocomplete |
| ErrorInspector | in-memory raw buffer | confirmedCode | Never emits a log line |
| ResultRow | public heading, rank, excerpt | openHit | No injected document HTML |
| ClaimLine | validated text, ordered references | openEvidence | Every factual line has at least one reference |
| PassageSheet | excerpt, source range, URL, release | openSource, save, close | Validate outbound origin in Rust |
| VersionPair | left and right state machines | retrySide, savePair | Receives no mixed result list |
| TraceRow | lexical rank, dense rank, contribution sum | toggleDetails | Distinguish missing values from zero |
| DecisionTile | saved id, title, scope, captured time | openLocal | Works after network state changes |
| HandoffPreview | approved public fields only | copy, share | Contains no hidden private fields |
| ReviewRow | old and new captures, state | markReviewed, retry | Human status distinct from automated label |

## State fixtures

Create offline stories for long headings, one long identifier, multiline code, conflicting passages, unavailable model, single-side timeout, right-to-left input, 200% type and missing theme preferences. Exercise keyboard focus before adding transitions.

## Implementation rule

Use one owner per interaction. A sheet primitive owns focus and dismissal. React owns view state. The Rust command layer owns persistence and approved outbound links. Copy only the dependency subset that passes size and accessibility review.
