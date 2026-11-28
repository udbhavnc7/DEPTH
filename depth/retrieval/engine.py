"""Retrieval engine: version filter -> sparse + dense candidates -> (weighted) RRF -> optional rerank.

Methods (baselines from the blueprint):
  bm25            B0  sparse only
  dense           B1  dense only
  hybrid          E1  BM25 + dense, RRF
  hybrid_rerank   E2  E1 + cross-encoder over the top-N fused candidates
  adaptive        E3  router chooses fusion weights per query
  adaptive_rerank E4  E3 + cross-encoder
"""
from __future__ import annotations

import json
import time
from dataclasses import dataclass, field

import numpy as np

from depth import config
from depth.corpus.chunk import load_chunks
from depth.index.bm25 import BM25Index
from depth.index.build import bm25_text, digest
from depth.index.dense import DenseIndex, passage_text
from depth.index.tokenizer import identifiers, tokenize
from depth.models import Chunk, Hit, Query
from depth.rerank.cross_encoder import rerank_scores
from depth.retrieval.fusion import rrf
from depth.retrieval.router import classify

METHODS = ["bm25", "dense", "hybrid", "hybrid_rerank", "adaptive", "adaptive_rerank"]
BASELINE_LABELS = {"bm25": "B0", "dense": "B1", "hybrid": "E1", "hybrid_rerank": "E2",
                   "adaptive": "E3", "adaptive_rerank": "E4"}


@dataclass
class SearchResult:
    query: Query
    method: str
    route: dict
    hits: list[Hit]
    lists: dict[str, list[Hit]] = field(default_factory=dict)
    timings_ms: dict = field(default_factory=dict)
    config: dict = field(default_factory=dict)

    def to_dict(self, engine: "Engine | None" = None, with_text: bool = True) -> dict:
        def hit(h: Hit) -> dict:
            d = h.to_dict()
            if engine is not None:
                c = engine.chunk(h.chunk_id)
                d.update({"version": c.version, "page": c.page, "anchor": c.anchor, "heading": c.heading,
                          "url": c.doc_url, "hash": c.hash})
                if with_text:
                    d["text"] = c.text
            return d
        return {
            "query": vars(self.query), "method": self.method, "route": self.route,
            "hits": [hit(h) for h in self.hits],
            "lists": {k: [hit(h) for h in v] for k, v in self.lists.items()},
            "timings_ms": self.timings_ms, "config": self.config,
        }


class Engine:
    def __init__(self, index_dir=config.INDEX_DIR):
        self.index_dir = index_dir
        self.meta = json.loads((index_dir / "meta.json").read_text())
        self.meta_mtime = (index_dir / "meta.json").stat().st_mtime_ns
        self.chunks: list[Chunk] = load_chunks(index_dir / "chunks.jsonl")
        if len(self.chunks) != self.meta["chunks"] or digest(self.chunks) != self.meta.get("chunk_digest"):
            raise RuntimeError("chunk store and index are out of sync; run `depth build`")
        self.by_id = {c.id: i for i, c in enumerate(self.chunks)}
        self.versions = np.array([c.version for c in self.chunks])
        self.bm25 = BM25Index.load(index_dir / "bm25.pkl")
        self.dense = DenseIndex.load(index_dir)
        if self.bm25.n_docs != len(self.chunks) or len(self.dense.matrix) != len(self.chunks):
            raise RuntimeError("index artifacts disagree on the number of chunks; run `depth build`")
        self.cfg = config.load_retrieval_config()

    # ---------- helpers ----------
    def chunk(self, chunk_id: str) -> Chunk:
        return self.chunks[self.by_id[chunk_id]]

    def available_versions(self) -> list[str]:
        return sorted(set(self.versions.tolist()))

    def mask(self, version: str | None) -> np.ndarray:
        if version is None:
            return np.ones(len(self.chunks), dtype=bool)
        if version not in self.available_versions():
            raise ValueError(f"unknown version {version!r}; available: {self.available_versions()}")
        return self.versions == version

    def identifier_presence(self, query: str) -> dict[str, dict[str, int]]:
        """Document frequency of each query identifier per version (exact term match)."""
        out = {}
        for ident in identifiers(query):
            term = ident.lower()
            out[ident] = {v: self.bm25.df(term, self.versions == v) for v in self.available_versions()}
        return out

    def stale(self) -> bool:
        manifest = json.loads(config.MANIFEST_PATH.read_text())
        return manifest.get("manifest_hash") != self.meta.get("manifest_hash")

    # ---------- search ----------
    def search(self, query: Query, method: str = "hybrid", top_k: int | None = None,
               overrides: dict | None = None) -> SearchResult:
        if method not in METHODS:
            raise ValueError(f"unknown method {method!r}; choose from {METHODS}")
        cfg = {**self.cfg, **(overrides or {})}
        top_k = top_k or cfg["top_k"]
        depth = max(cfg["candidate_depth"], top_k)
        timings = {}
        t = time.perf_counter()
        route = classify(query.text)
        mask = self.mask(query.version)  # version filter applied to BOTH retrievers before top-K
        timings["route_filter"] = (time.perf_counter() - t) * 1000

        lists: dict[str, list[Hit]] = {}
        if method != "dense":
            t = time.perf_counter()
            res = self.bm25.search(query.text, mask, depth)
            lists["bm25"] = [Hit(self.chunks[d].id, "bm25", r, s, {"terms": c})
                             for r, (d, s, c) in enumerate(res, 1)]
            timings["bm25"] = (time.perf_counter() - t) * 1000
        if method != "bm25":
            t = time.perf_counter()
            qv = self.dense.embed_query(query.text)
            timings["embed_query"] = (time.perf_counter() - t) * 1000
            t = time.perf_counter()
            res = self.dense.search(qv, mask, depth, backend=cfg.get("dense_backend", "numpy"))
            lists["dense"] = [Hit(self.chunks[d].id, "dense", r, s) for r, (d, s) in enumerate(res, 1)]
            timings["dense"] = (time.perf_counter() - t) * 1000

        if method in ("bm25", "dense"):
            hits = lists[method][:top_k]
        else:
            t = time.perf_counter()
            route_name = route["route"] if method.startswith("adaptive") else "hybrid"
            weights = cfg["route_weights"][route_name]
            fused = rrf({name: [self.by_id[h.chunk_id] for h in hl] for name, hl in lists.items()},
                        k=cfg["rrf_k"], weights=weights)
            hits = [Hit(self.chunks[d].id, "rrf", r, s, c) for r, (d, s, c) in enumerate(fused, 1)]
            lists["fused"] = hits[: max(top_k, cfg["rerank_n"])]
            timings["fusion"] = (time.perf_counter() - t) * 1000
            if method.endswith("_rerank"):
                t = time.perf_counter()
                n = cfg["rerank_n"]
                head = hits[:n]
                scores = rerank_scores(query.text, [passage_text(self.chunk(h.chunk_id).heading,
                                                                 self.chunk(h.chunk_id).text) for h in head])
                order = sorted(range(len(head)), key=lambda i: -scores[i])
                reranked = []
                for new_rank, i in enumerate(order, 1):
                    h = head[i]
                    reranked.append(Hit(h.chunk_id, "rerank", new_rank, scores[i],
                                        {**h.contributions, "fused_rank": h.rank, "rerank_score": round(scores[i], 4)}))
                hits = reranked + [Hit(h.chunk_id, "rrf", n + j + 1, h.score, h.contributions)
                                   for j, h in enumerate(hits[n:])]
                lists["rerank"] = reranked
                timings["rerank"] = (time.perf_counter() - t) * 1000
            hits = hits[:top_k]
        timings["total"] = sum(timings.values())
        timings = {k: round(v, 2) for k, v in timings.items()}
        query.route = route["route"]
        used = {k: cfg[k] for k in ("rrf_k", "candidate_depth", "rerank_n")}
        used.update(top_k=top_k, method=method, version=query.version)
        return SearchResult(query, method, route, hits, lists, timings, used)


_engine: Engine | None = None


def get_engine(reload: bool = False) -> Engine:
    """Process-wide engine; reloads automatically when a rebuild swapped in a new index."""
    global _engine
    meta = config.INDEX_DIR / "meta.json"
    if _engine is None or reload or (meta.exists() and meta.stat().st_mtime_ns != _engine.meta_mtime):
        _engine = Engine()
    return _engine


__all__ = ["Engine", "get_engine", "METHODS", "BASELINE_LABELS", "SearchResult", "tokenize", "bm25_text"]
