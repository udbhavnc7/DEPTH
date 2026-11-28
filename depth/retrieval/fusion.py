"""Weighted reciprocal rank fusion: RRF(d) = sum_i w_i / (k + rank_i(d)); absent lists add 0."""
from __future__ import annotations


def rrf(lists: dict[str, list[int]], k: int = 60, weights: dict[str, float] | None = None) -> list[tuple[int, float, dict]]:
    scores: dict[int, float] = {}
    contrib: dict[int, dict] = {}
    for name, docs in lists.items():
        w = (weights or {}).get(name, 1.0)
        for rank, d in enumerate(docs, start=1):
            s = w / (k + rank)
            scores[d] = scores.get(d, 0.0) + s
            contrib.setdefault(d, {})[name] = {"rank": rank, "rrf": round(s, 6)}
    order = sorted(scores, key=lambda d: (-scores[d], min(c["rank"] for c in contrib[d].values())))
    return [(d, scores[d], contrib[d]) for d in order]
