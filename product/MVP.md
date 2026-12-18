# Release contract

M0 is an engineering prototype. R1 is the first usable public release. R2 and R3 require a new go-ahead after observing the preceding gate. Avoid implementing future features behind visible disabled buttons.

| Boundary | M0 | R1 | Later |
| --- | --- | --- | --- |
| Corpus | Two pinned MERGE sections and error rows | Full allowed English sections for 16 and 17 with a coverage report | Additional releases and products with separate judgments |
| Search | Exact retrieval and proof reader | Self-built BM25, exact dense retrieval, measured fusion, optional explanations | Reranker, adaptive routing, offline packs |
| Context | One temporary version | Local profiles and per-query override | Explicit repository manifest import |
| Decisions | One in-memory comparison | Saved pairs, notes, collections, single recheck, export | Review queues and teams |
| Research | Small regression set | 120–150 judged questions, release report, compact Lab | Expanded gold set and comparisons across products |

## R1 completion

Run the acceptance matrix in this folder. Launch only after device gates, citation checks, fallback paths, deletion tests and benchmark documentation pass. If generation cannot meet its gates, keep it disabled, state the reduced scope in the release note and seek a product decision before calling R1 complete.

## Exclusions

No arbitrary PDF uploads, live browsing, executable snippets, database connections, repository credentials, background scanning, required login, community feed or automatic production recommendations. Explanations are scoped to selected public manuals. Live database values and undocumented behaviour remain unknown.
