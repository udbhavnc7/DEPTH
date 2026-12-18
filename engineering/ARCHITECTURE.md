# Architecture and trust boundaries

One installable mobile client, one online search service and an offline operator tool share versioned contracts. The phone build must not import embedding libraries, server Lua policies or model weights. Use separate Cargo feature sets and inspect the final dependency tree.

~~~mermaid
flowchart TD
    UI["React views"] --> Bridge["Tauri commands"]
    Bridge --> Local["Device SQLite"]
    Bridge --> API["Axum API"]
    API --> Scope["Pin snapshot"]
    Scope --> Lex["Rust postings and Lua BM25"]
    Scope --> Vec["CPU embedding and exact scan"]
    Lex --> Rank["Lua rank fusion"]
    Vec --> Rank
    Rank --> Check["Rust evidence checks"]
    Check --> Hits["Search results"]
    Check --> Model["Optional explanation"]
    Model --> Gate["Claim and source checks"]
    Gate --> Reply["Claims or abstention"]
~~~

## Three data paths

- Device-only data includes project labels, private notes, recents, raw error buffers and saved decisions. Save and export operate without a server round-trip. Only confirmed query fields enter networking.
- Query data passes through an explicitly selected endpoint. The service processes the text in memory, fetches public sources and returns immutable evidence. Only low-cardinality timing and outcome counts persist.
- Operator data comes from approved source snapshots. A separate CLI builds a manifest, sections, postings, vectors, reviewed facts and a validation report in staging. A single publication step selects the verified generation.

## Trust boundaries

Treat UI input, model output and documentation HTML as untrusted. The Rust host owns version filters, URL checks, persistence, final source validation and all external calls. Lua can influence relevance but cannot expand scope. The model has no tools. A remote source opens outside the privileged WebView. A query cannot trigger crawling.

## Deployment and recovery

Use one service process per loaded catalog generation initially. Bind each request to an immutable snapshot handle. Retain old handles while readers finish. Deploy new catalog artifacts alongside old ones. If the service restarts, reconstruct allowed handles from verified manifests. Roll back by switching the published catalog and reloading its matching artifacts.
