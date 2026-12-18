# Stack decision · Option A

| Layer | Selected | Job | Check before locking |
| --- | --- | --- | --- |
| Mobile shell | Tauri 2 and Rust | Thin native bridge, networking, local SQLite and platform hooks | Build signed release candidates on real Android and iOS |
| UI | React, strict TypeScript, Vite, Tailwind | Static bundled screens | Confirm CSS support on oldest supported WebViews |
| Components | Selected Konsta controls, shadcn patterns, Lucide | Mobile touch conventions and evidence components | Choose one implementation per control. Measure imported cost |
| State | TanStack Query and Zustand | Temporary server requests and small UI state | Keep sensitive search data out of persisted caches |
| Persistence | SQLite through Rust with parameterised queries | Device library and separate backend metadata | Foreign keys, migrations, storage pressure |
| Service | Axum, Tokio, Rust | Validated HTTP endpoints and bounded CPU workers | Abort propagation and backpressure |
| Search policy | Vendored Lua 5.4 via mlua | Token rules, BM25 formula, RRF, evidence policy | Fixed trusted modules, reproducible fixtures |
| Index | Rust postings and contiguous normalised vectors | Version isolation and exact dot products | Fit one snapshot per supported release into budget |
| Embeddings | FastEmbed with ONNX and pinned BGE-small-en-v1.5 candidate | CPU embeddings on server | Check model licence, digest, dimension and retrieval quality |
| Generation | Server-side Ollama adapter, off by default | Optional cited paraphrases | Pin an approved model after evidence tests. No automatic cloud fallback |
| Quality | Cargo tests, Vitest, Testing Library, Playwright and physical-device scripts | Contracts, logic and UI | Run native scenarios separately from browser tests |

No Redis, hosted vector database, additional Python service, authentication SDK or analytics SDK is required for R1. A future Gemini adapter would require explicit data-flow review and consent. Pin exact releases at implementation time and commit Rust and JS lockfiles. The documentation package does not prescribe untested dependency versions.

## Primary references

- [Tauri mobile prerequisites](https://v2.tauri.app/start/prerequisites/), [WebView versions](https://v2.tauri.app/reference/webview-versions/) and [architecture](https://v2.tauri.app/concept/architecture/).
- [mlua features](https://github.com/mlua-rs/mlua/blob/main/README.md), [Axum](https://docs.rs/axum/latest/axum/), [FastEmbed](https://docs.rs/fastembed/latest/fastembed/), [candidate model card](https://huggingface.co/BAAI/bge-small-en-v1.5) and [Ollama structured outputs](https://docs.ollama.com/capabilities/structured-outputs).
