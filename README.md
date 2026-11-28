# DEPTH — version-aware hybrid retrieval and RAG engine

**Find the right passage for the right technical version.**

DEPTH is a retrieval engine for questions about the PostgreSQL docs. It handles both exact identifiers
(`max_connections`, `40P01`, `pg_basebackup -D`) and plain-language questions
("the connection pool is overloaded"). It answers only from the docs for the version you ask about.
Retrieval quality is measured separately from answer quality, against hand-judged relevance labels.

The corpus is the PostgreSQL **16** and **17** documentation, limited to an allowlist of 52 pages.
The blueprint's MVP boundary also rules out generic PDF ingestion, web browsing and command execution.

## Pipeline

```
allowlisted docs ─▶ HTML section parser ─▶ structure-aware chunks (version, anchor, heading, offsets, hash)
                                            │
                       ┌────────────────────┴────────────────────┐
              self-built BM25 inverted index          dense embeddings (bge-small, exact search)
                       └──────── version filter applied to BOTH before top-K ────────┘
                                            │
                     query router ─▶ weighted RRF ─▶ optional cross-encoder rerank
                                            │
          evidence pack (whole chunks only) ─▶ extractive cited answer ─▶ citation verification
                                            │
            answered | needs_version | not_in_version | abstain (calibrated threshold)
```

| Component | Where | Notes |
|---|---|---|
| Allowlisted fetcher + manifest | `depth/corpus/fetch.py`, `corpus/allowlist.json`, `corpus/manifest.json` | Exact URL allowlist, no redirects followed, SHA-256 per snapshot, release label (16.x / 17.x) |
| Structural parser / chunker | `depth/corpus/parse.py`, `chunk.py` | One section per anchor (sections, GUC `<dt>` entries, tables, error-code classes). Code blocks are never split mid-block. Generated ids are replaced with stable title slugs. Duplicate chunks are dropped |
| Identifier-aware tokenizer | `depth/index/tokenizer.py` | Each identifier is indexed whole, split into parts, and again case-sensitively (`=-D` vs `=-d`). Also handles SQLSTATE codes and flags. Light stemming that never touches identifiers |
| BM25 | `depth/index/bm25.py` | Self-built postings and BM25 scoring with per-term score breakdowns. IDF variant `ln(1 + (N − df + 0.5)/(df + 0.5))`, which is never negative |
| Dense | `depth/index/dense.py` | `BAAI/bge-small-en-v1.5`, normalized vectors, exact NumPy search (FAISS `IndexFlatIP` optional). Embeddings are cached by content hash |
| Fusion / routing | `depth/retrieval/fusion.py`, `router.py`, `engine.py` | `RRF(d) = Σ wᵢ/(k + rankᵢ(d))`; the router weights lexical vs semantic lists per query |
| Rerank | `depth/rerank/cross_encoder.py` | `cross-encoder/ms-marco-MiniLM-L-6-v2` over the fused top-N |
| Grounded answers | `depth/generation/answer.py` | Extractive: every sentence is copied verbatim from a cited chunk, so no unsupported defaults can be stated. Docs are treated as untrusted data |
| API | `depth/api/app.py` | `GET /api/corpora`, `POST /api/search`, `POST /api/ask`, `POST /api/eval`, `GET /api/chunks/{id}`, traces and saved results (SQLite) |
| Evaluation | `depth/eval/`, `eval/questions_src.py` → `eval/questions.jsonl` | 139 hand-judged questions in 8 categories. Dev/test split by topic. Bootstrap CIs and paired bootstrap tests |
| UI | `ui/` (React + Vite) | Ask, Retrieval Lab, Corpus manager, Benchmark report, source passage viewer |

Methods (baselines from the blueprint): **B0** `bm25`, **B1** `dense`, **E1** `hybrid` (RRF),
**E2** `hybrid_rerank`, **E3** `adaptive` (routed weights), **E4** `adaptive_rerank`.
All methods use the same index snapshot, version scope, top-K and context budget.

## Quick start

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install torch --index-url https://download.pytorch.org/whl/cpu   # CPU-only wheels
pip install -e ".[dev,faiss]"

depth fetch            # download the allowlisted snapshot -> data/raw, corpus/manifest.json
depth build            # parse, chunk, BM25 + dense indexes -> index_store/  (≈4 min on 2 CPUs first time, cached after)
depth search "pg_basebackup -D" -v 17 -m hybrid
depth ask "How do I set transaction_timeout?" -v 16      # -> not_in_version (only documented for 17)
depth refresh          # re-fetch the allowlist; rebuild only if a snapshot changed (unchanged chunks reuse cached embeddings)
depth tune             # tune RRF k / depth / route weights / rerank N / abstention / citation selection on the DEV split only
depth eval --split test  # benchmark -> reports/benchmark.{json,md} + charts

cd ui && npm install && npm run build && cd ..
depth serve            # API + built UI on http://127.0.0.1:8000
```

For UI development, run `npm run dev` inside `ui/`; it proxies `/api` to port 8000.
The UI needs Node ≥ 20.19.

## Evaluation

`eval/questions_src.py` is the human-authored source for the questions. Each question has a version
and a set of relevant sections, graded **2** (directly answers) or **1** (partially relevant).
`python eval/questions_src.py` checks every anchor against the chunk store and writes
`eval/questions.jsonl`. Questions that share a judged section or a primary page are grouped, and
each group goes entirely to dev or entirely to test, so no judged section is used for both.

| Category | n | What it tests |
|---|---|---|
| exact_identifier | 40 | GUCs, SQLSTATE codes, CLI flags, functions, views |
| semantic | 30 | paraphrased intent without identifiers |
| troubleshooting | 20 | error messages and symptoms |
| cross_section | 10 | answers that span several sections |
| version_specific | 12 | same question, different gold per version (release notes, `pg_stat_bgwriter` → `pg_stat_checkpointer`) |
| wrong_version | 12 | 17-only features asked against 16 → must not answer |
| unanswerable | 10 | outside the corpus → must abstain |
| missing_version | 5 | no version given and the answer differs → must ask |

Relevance is judged per section. Several chunks from one section count once, and a chunk from
another version is never relevant. Metrics: Recall@5/10, MRR@10, NDCG@10, version violation rate,
citation precision, citation resolution and verbatim checks, status accuracy (answered / abstain /
not_in_version / needs_version), and expected-fact accuracy with a gold-evidence upper bound.
Latency is reported as p50/p95, with retrieval and generation measured separately.

RRF `k`, candidate depth, route weights, rerank depth, the abstention threshold and the answer
citation-selection margin/cap (maximizing cited-section F1) are tuned on the **dev** split only. They are stored in `config/retrieval.json`, and results are reported on the
held-out **test** split. See [`reports/benchmark.md`](reports/benchmark.md).

## Design decisions and limits

- **Version filtering happens before ranking.** Both retrievers compute scores only over chunks of the
  requested version, so a wrong-version chunk can never enter the fused list. Tests check this for
  every method.
- **Identifier presence check.** If a queried identifier (for example `transaction_timeout`) has zero
  postings in the requested version but appears in another, DEPTH says so. It does not answer from
  similar-looking passages.
- **Missing version.** If no version is given and the best evidence differs between versions, DEPTH
  asks which version you use instead of picking one.
- **Abstention** uses the cross-encoder's top score, plus a bonus when every query identifier appears
  verbatim in the evidence. The threshold is calibrated for balanced accuracy on dev.
- **Extractive generation** keeps answers grounded but sometimes terse. A hosted LLM is deliberately
  not used, so no documents leave the machine.
- **Safe rebuilds.** `depth build` writes chunks, BM25, dense vectors and `meta.json` into
  `index_store.tmp/` and swaps the directory in at the end. The engine checks a chunk digest and
  artifact sizes on load, and a running server reloads when the index changes. Embeddings are
  cached per model in `data/embedding_cache/`, keyed by a hash of the full passage text.
- **Incremental refresh.** `depth refresh` compares each snapshot's SHA-256 with the manifest and
  reports added, changed and removed pages. It rebuilds only when the manifest changed; `meta.json`
  records the chunk diff and how many chunks were actually re-embedded.
- BM25 statistics (N, df, avgdl) are computed over the whole multi-version corpus. Filtering affects
  the candidate set only.
- Dev-set tuning differences are small, with overlapping CIs on about 40 dev questions. Treat the
  tuned values as reasonable defaults, not as significant wins.
- The reranker costs about 1 s per query on 2 CPU cores. The Retrieval Lab and the benchmark report
  show this trade-off.
