# DEPTH benchmark — test split

Index `39ccb4fb-8483e1b72413` · 3564 chunks · embed model `BAAI/bge-small-en-v1.5` · 91 questions · generated 2026-11-28T08:24:17+00:00

| | Method | Recall@5 | Recall@10 | MRR@10 | NDCG@10 | Version violations | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| B0 | `bm25` | 0.726 [0.64, 0.81] | 0.807 [0.73, 0.88] | 0.750 [0.66, 0.83] | 0.707 [0.63, 0.78] | 0 | 1.3 | 2.3 |
| B1 | `dense` | 0.742 [0.67, 0.82] | 0.860 [0.80, 0.92] | 0.806 [0.73, 0.88] | 0.743 [0.68, 0.80] | 0 | 23.9 | 82.6 |
| E1 | `hybrid` | 0.797 [0.72, 0.86] | 0.866 [0.81, 0.92] | 0.814 [0.74, 0.88] | 0.766 [0.70, 0.82] | 0 | 24.8 | 106.6 |
| E2 | `hybrid_rerank` | 0.806 [0.73, 0.87] | 0.866 [0.81, 0.92] | 0.868 [0.81, 0.93] | 0.807 [0.75, 0.86] | 0 | 561.2 | 647.5 |
| E3 | `adaptive` | 0.810 [0.74, 0.88] | 0.863 [0.81, 0.91] | 0.824 [0.75, 0.89] | 0.778 [0.72, 0.84] | 0 | 26.9 | 114.4 |
| E4 | `adaptive_rerank` | 0.808 [0.74, 0.87] | 0.863 [0.81, 0.91] | 0.870 [0.81, 0.93] | 0.806 [0.75, 0.86] | 0 | 558.6 | 588.6 |

Paired bootstrap of NDCG@10 against the strongest single retriever (`dense`):

| Method | Mean Δ NDCG@10 | 95% CI | P(not better) |
|---|---|---|---|
| `hybrid` | +0.023 | [-0.019, +0.064] | 0.152 |
| `hybrid_rerank` | +0.064 | [+0.016, +0.112] | 0.004 |
| `adaptive` | +0.035 | [-0.002, +0.071] | 0.030 |
| `adaptive_rerank` | +0.062 | [+0.014, +0.110] | 0.004 |

## NDCG@10 by category

| Method | cross_section | exact_identifier | semantic | troubleshooting | version_specific |
|---|---|---|---|---|---|
| `bm25` | 0.620 | 0.862 | 0.573 | 0.717 | 0.577 |
| `dense` | 0.652 | 0.845 | 0.689 | 0.720 | 0.654 |
| `hybrid` | 0.643 | 0.900 | 0.659 | 0.762 | 0.692 |
| `hybrid_rerank` | 0.681 | 0.963 | 0.739 | 0.708 | 0.709 |
| `adaptive` | 0.662 | 0.909 | 0.678 | 0.757 | 0.720 |
| `adaptive_rerank` | 0.695 | 0.963 | 0.719 | 0.708 | 0.724 |

## Grounded answers (`hybrid_rerank`)

| Metric | Value |
|---|---|
| status_accuracy | 0.9451 |
| answered_rate_on_answerable | 0.9452 |
| false_abstention_rate | 0.0548 |
| abstention_recall_on_negatives | 0.9333 |
| clarification_rate_missing_version | 1.0 |
| citation_precision | 0.6981 |
| citations_resolve_rate | 1.0 |
| citations_verified_rate | 1.0 |
| wrong_version_citations | 0 |
| answer_expect_accuracy | 0.75 |
| gold-evidence upper bound (expect accuracy) | 0.75 |
| end-to-end latency p50 / p95 ms | 778.7 / 979.8 |
| generation latency p50 / p95 ms | 257.9 / 451.7 |

Status accuracy by category:

| Category | Status accuracy |
|---|---|
| cross_section | 1.0 |
| exact_identifier | 1.0 |
| missing_version | 1.0 |
| semantic | 0.9474 |
| troubleshooting | 0.9091 |
| unanswerable | 0.8571 |
| version_specific | 0.75 |
| wrong_version | 1.0 |

### Answer-level failures

| id | category | expected | got | confidence |
|---|---|---|---|---|
| q063 | semantic | answered | abstain | -1.486 |
| q071 | troubleshooting | answered | abstain | -9.903 |
| q101 | version_specific | answered | abstain | -5.0 |
| q111 | version_specific | answered | abstain | -4.255 |
| q128 | unanswerable | abstain|not_in_version | answered | 5.725 |

## Index cost

- Build timings (s): {'chunking': 2.55, 'bm25': 0.92, 'dense': 0.03}
- BM25: {'docs': 3564, 'terms': 14751, 'avgdl': 92.85, 'postings': 204070, 'k1': 1.2, 'b': 0.75}
- Files (bytes): {'bm25.pkl': 2892644, 'dense.json': 47, 'dense.npy': 5474432, 'embedding_cache.npz': 3622912, 'meta.json': 492}

![metrics](metrics_by_method.png)

![categories](ndcg_by_category.png)

![latency](latency.png)
