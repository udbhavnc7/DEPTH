"""Retrieval metrics over section-level relevance judgments (qrels).

A chunk is relevant when it belongs to a judged section (anchor) *in the question's version*.
Several chunks of one section count once (the first occurrence), so long sections that are split
into many chunks cannot inflate recall or NDCG."""
from __future__ import annotations

import math
import random


def gold_map(q: dict) -> dict[str, int]:
    return {g["anchor"]: g["grade"] for g in q["gold"]}


def judged(hits: list[dict], q: dict) -> list[int]:
    """Grade per ranked hit, 0 for irrelevant/duplicate-section/wrong-version hits."""
    gm, seen, out = gold_map(q), set(), []
    for h in hits:
        g = gm.get(h["anchor"], 0) if h["version"] == q["version"] else 0
        if g and h["anchor"] in seen:
            g = 0
        if g:
            seen.add(h["anchor"])
        out.append(g)
    return out


def recall_at(grades: list[int], q: dict, k: int) -> float:
    return sum(1 for g in grades[:k] if g) / max(1, len(q["gold"]))


def mrr_at(grades: list[int], k: int = 10) -> float:
    for i, g in enumerate(grades[:k], 1):
        if g:
            return 1.0 / i
    return 0.0


def ndcg_at(grades: list[int], q: dict, k: int = 10) -> float:
    dcg = sum((2 ** g - 1) / math.log2(i + 1) for i, g in enumerate(grades[:k], 1))
    ideal = sorted((g["grade"] for g in q["gold"]), reverse=True)[:k]
    idcg = sum((2 ** g - 1) / math.log2(i + 1) for i, g in enumerate(ideal, 1))
    return dcg / idcg if idcg else 0.0


def version_violations(hits: list[dict], version: str | None) -> int:
    return 0 if version is None else sum(1 for h in hits if h["version"] != version)


def percentile(xs: list[float], p: float) -> float:
    if not xs:
        return 0.0
    s = sorted(xs)
    i = (len(s) - 1) * p / 100
    lo, hi = math.floor(i), math.ceil(i)
    return s[lo] + (s[hi] - s[lo]) * (i - lo)


def bootstrap_ci(xs: list[float], n: int = 2000, alpha: float = 0.05, seed: int = 13) -> tuple[float, float, float]:
    if not xs:
        return (0.0, 0.0, 0.0)
    rng = random.Random(seed)
    means = sorted(sum(rng.choice(xs) for _ in xs) / len(xs) for _ in range(n))
    return (sum(xs) / len(xs), means[int(n * alpha / 2)], means[int(n * (1 - alpha / 2)) - 1])


def paired_bootstrap(a: list[float], b: list[float], n: int = 2000, seed: int = 7) -> dict:
    """Mean of (a - b) with a 95% CI and the fraction of resamples where a <= b."""
    diffs = [x - y for x, y in zip(a, b)]
    mean, lo, hi = bootstrap_ci(diffs, n=n, seed=seed)
    rng = random.Random(seed)
    worse = sum(1 for _ in range(n) if sum(rng.choice(diffs) for _ in diffs) <= 0) / n if diffs else 1.0
    return {"mean_diff": mean, "ci95": [lo, hi], "p_not_better": worse}
