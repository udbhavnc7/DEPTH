# DEPTH benchmark — test split

Index `39ccb4fb-be0519aa19c5` · 3564 chunks · embed model `BAAI/bge-small-en-v1.5` · 87 questions · generated 2026-11-28T08:51:35+00:00

| | Method | Recall@5 | Recall@10 | MRR@10 | NDCG@10 | Version violations | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| B0 | `bm25` | 0.745 [0.66, 0.82] | 0.811 [0.73, 0.88] | 0.765 [0.68, 0.85] | 0.719 [0.64, 0.79] | 0 | 0.8 | 1.3 |
| B1 | `dense` | 0.730 [0.65, 0.80] | 0.846 [0.78, 0.90] | 0.791 [0.71, 0.87] | 0.731 [0.67, 0.79] | 0 | 23.2 | 99.8 |
| E1 | `hybrid` | 0.781 [0.71, 0.85] | 0.846 [0.79, 0.90] | 0.824 [0.75, 0.89] | 0.759 [0.70, 0.82] | 0 | 24.3 | 116.4 |
| E2 | `hybrid_rerank` | 0.782 [0.70, 0.85] | 0.846 [0.79, 0.90] | 0.845 [0.78, 0.91] | 0.780 [0.71, 0.84] | 0 | 559.7 | 650.7 |
| E3 | `adaptive` | 0.786 [0.71, 0.86] | 0.851 [0.79, 0.91] | 0.828 [0.75, 0.90] | 0.770 [0.71, 0.83] | 0 | 23.9 | 103.9 |
| E4 | `adaptive_rerank` | 0.784 [0.71, 0.85] | 0.851 [0.79, 0.91] | 0.868 [0.80, 0.93] | 0.796 [0.74, 0.85] | 0 | 622.6 | 666.9 |

Paired bootstrap of NDCG@10 against the strongest single retriever (`dense`):

| Method | Mean Δ NDCG@10 | 95% CI | P(not better) |
|---|---|---|---|
| `hybrid` | +0.028 | [-0.018, +0.077] | 0.121 |
| `hybrid_rerank` | +0.049 | [-0.007, +0.111] | 0.049 |
| `adaptive` | +0.039 | [+0.002, +0.078] | 0.019 |
| `adaptive_rerank` | +0.064 | [+0.008, +0.124] | 0.009 |

## NDCG@10 by category

| Method | cross_section | exact_identifier | semantic | troubleshooting | version_specific |
|---|---|---|---|---|---|
| `bm25` | 0.616 | 0.860 | 0.610 | 0.784 | 0.577 |
| `dense` | 0.602 | 0.842 | 0.644 | 0.792 | 0.654 |
| `hybrid` | 0.614 | 0.900 | 0.655 | 0.830 | 0.637 |
| `hybrid_rerank` | 0.592 | 0.962 | 0.744 | 0.742 | 0.542 |
| `adaptive` | 0.640 | 0.899 | 0.676 | 0.830 | 0.652 |
| `adaptive_rerank` | 0.616 | 0.962 | 0.735 | 0.742 | 0.676 |

## Grounded answers (`hybrid_rerank`)

| Metric | Value |
|---|---|
| status_accuracy | 0.954 |
| answered_rate_on_answerable | 0.9565 |
| false_abstention_rate | 0.0435 |
| abstention_recall_on_negatives | 0.9333 |
| clarification_rate_missing_version | 1.0 |
| citation_precision | 0.7652 |
| citation_recall | 0.5889 |
| citations_resolve_rate | 1.0 |
| citations_verified_rate | 1.0 |
| wrong_version_citations | 0 |
| answer_expect_accuracy | 0.5 (n=2) |
| gold-evidence upper bound (expect accuracy) | 0.5 |
| end-to-end latency p50 / p95 ms | 810.2 / 1193.4 |
| generation latency p50 / p95 ms | 276.1 / 579.5 |

Status accuracy by category:

| Category | Status accuracy |
|---|---|
| cross_section | 1.0 |
| exact_identifier | 1.0 |
| missing_version | 1.0 |
| semantic | 0.95 |
| troubleshooting | 1.0 |
| unanswerable | 0.8571 |
| version_specific | 0.75 |
| wrong_version | 1.0 |

### Answer-level failures

| id | category | expected | got | confidence |
|---|---|---|---|---|
| q063 | semantic | answered | abstain | -1.486 |
| q101 | version_specific | answered | abstain | -5.0 |
| q111 | version_specific | answered | abstain | -6.612 |
| q128 | unanswerable | abstain|not_in_version | answered | 5.725 |

## Index cost

- Build timings (s): {'chunking': 3.39, 'bm25': 1.13, 'dense': 459.79}
- BM25: {'docs': 3564, 'terms': 14751, 'avgdl': 92.85, 'postings': 204070, 'k1': 1.2, 'b': 0.75}
- Files (bytes): {'bm25.pkl': 2892644, 'dense.json': 47, 'dense.npy': 5474432, 'chunks.jsonl': 3880674}

![metrics](metrics_by_method.png)

![categories](ndcg_by_category.png)

![latency](latency.png)
