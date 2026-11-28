import math

import numpy as np

from depth.eval import metrics as M
from depth.index.bm25 import BM25Index
from depth.retrieval.fusion import rrf

DOCS = [
    "max_connections determines the maximum number of concurrent connections",
    "shared_buffers sets the amount of memory for shared buffers",
    "connections are limited by kernel resources",
    "max_connections max_connections repeated identifier",
]


def test_bm25_scores_match_formula():
    idx = BM25Index().build(DOCS)
    res = idx.search("max_connections", k=10)
    assert [d for d, _, _ in res][:2] == [3, 0]
    d, score, contrib = res[0]
    assert math.isclose(score, sum(contrib.values()), rel_tol=1e-4)
    # Manual BM25 for the whole-identifier term in doc 3.
    from depth.index.tokenizer import tokenize
    n, df = len(DOCS), 2
    tf = tokenize(DOCS[3]).count("max_connections")
    dl, avgdl = len(tokenize(DOCS[3])), idx.avgdl
    idf = math.log(1 + (n - df + 0.5) / (df + 0.5))
    expected = idf * tf * 2.2 / (tf + 1.2 * (1 - 0.75 + 0.75 * dl / avgdl))
    assert math.isclose(contrib["max_connections"], expected, rel_tol=1e-3)


def test_bm25_idf_is_positive_and_mask_applies_before_topk():
    idx = BM25Index().build(DOCS)
    assert idx.idf("connection") > 0
    mask = np.array([False, True, True, False])
    assert {d for d, _, _ in idx.search("max_connections connections", mask, k=10)} <= {1, 2}


def test_rrf_formula_and_absent_lists():
    fused = rrf({"a": [1, 2, 3], "b": [3, 4]}, k=60)
    scores = {d: s for d, s, _ in fused}
    assert math.isclose(scores[3], 1 / 63 + 1 / 61)
    assert math.isclose(scores[4], 1 / 62)  # absent from list a contributes 0
    assert fused[0][0] == 3
    weighted = {d: s for d, s, _ in rrf({"a": [1], "b": [2]}, k=10, weights={"a": 1.0, "b": 0.5})}
    assert weighted[1] > weighted[2]


def test_metrics_section_level():
    q = {"version": "17", "gold": [{"anchor": "A", "grade": 2}, {"anchor": "B", "grade": 1}]}
    hits = [{"anchor": "X", "version": "17"}, {"anchor": "A", "version": "17"}, {"anchor": "A", "version": "17"},
            {"anchor": "B", "version": "16"}]
    g = M.judged(hits, q)
    assert g == [0, 2, 0, 0]  # duplicate section and wrong-version hit do not count
    assert M.recall_at(g, q, 10) == 0.5
    assert M.mrr_at(g) == 0.5
    assert 0 < M.ndcg_at(g, q) < 1
    assert M.version_violations(hits, "17") == 1
