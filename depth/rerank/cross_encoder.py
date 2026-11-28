"""Optional cross-encoder reranker over the fused top-N candidates."""
from __future__ import annotations

from functools import lru_cache

from depth import config


@lru_cache(maxsize=1)
def get_reranker(name: str = config.RERANK_MODEL):
    from sentence_transformers import CrossEncoder

    return CrossEncoder(name, device="cpu", max_length=384)


def rerank_scores(query: str, passages: list[str]) -> list[float]:
    if not passages:
        return []
    return [float(s) for s in get_reranker().predict([(query, p) for p in passages], batch_size=16,
                                                       show_progress_bar=False)]
