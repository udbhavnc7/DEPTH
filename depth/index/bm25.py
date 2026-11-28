"""Self-built BM25 inverted index.

score(q, d) = sum_t IDF(t) * tf(t,d) * (k1 + 1) / (tf(t,d) + k1 * (1 - b + b * |d| / avgdl))

IDF variant: Lucene/BM25+ style ``ln(1 + (N - df + 0.5) / (df + 0.5))`` which is always positive,
so very common terms never contribute negative evidence. Statistics (N, df, avgdl) are computed
over the full multi-version corpus; the version filter is applied to the candidate set before
top-K selection, so filtered-out documents can never be returned."""
from __future__ import annotations

import math
import pickle
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np

from depth.index.tokenizer import tokenize


class BM25Index:
    def __init__(self, k1: float = 1.2, b: float = 0.75):
        self.k1, self.b = k1, b
        self.vocab: dict[str, int] = {}
        self.postings_docs: list[np.ndarray] = []
        self.postings_tf: list[np.ndarray] = []
        self.doc_len = np.zeros(0, dtype=np.float32)
        self.avgdl = 0.0
        self.n_docs = 0

    # ---------- build ----------
    def build(self, docs: list[str]) -> "BM25Index":
        tmp: dict[str, list[tuple[int, int]]] = defaultdict(list)
        lengths = []
        for i, text in enumerate(docs):
            terms = tokenize(text)
            lengths.append(len(terms))
            for term, tf in Counter(terms).items():
                tmp[term].append((i, tf))
        self.n_docs = len(docs)
        self.doc_len = np.asarray(lengths, dtype=np.float32)
        self.avgdl = float(self.doc_len.mean()) if self.n_docs else 0.0
        for term in sorted(tmp):
            self.vocab[term] = len(self.postings_docs)
            plist = tmp[term]
            self.postings_docs.append(np.fromiter((d for d, _ in plist), dtype=np.int32, count=len(plist)))
            self.postings_tf.append(np.fromiter((t for _, t in plist), dtype=np.float32, count=len(plist)))
        return self

    # ---------- query ----------
    def df(self, term: str, mask: np.ndarray | None = None) -> int:
        tid = self.vocab.get(term)
        if tid is None:
            return 0
        docs = self.postings_docs[tid]
        return int(mask[docs].sum()) if mask is not None else len(docs)

    def idf(self, term: str) -> float:
        df = self.df(term)
        return math.log(1 + (self.n_docs - df + 0.5) / (df + 0.5)) if df else 0.0

    def _term_scores(self, term: str) -> tuple[np.ndarray, np.ndarray] | None:
        tid = self.vocab.get(term)
        if tid is None:
            return None
        docs, tf = self.postings_docs[tid], self.postings_tf[tid]
        norm = self.k1 * (1 - self.b + self.b * self.doc_len[docs] / self.avgdl)
        return docs, self.idf(term) * tf * (self.k1 + 1) / (tf + norm)

    def search(self, query: str, mask: np.ndarray | None = None, k: int = 50) -> list[tuple[int, float, dict]]:
        qterms = Counter(tokenize(query))
        scores = np.zeros(self.n_docs, dtype=np.float32)
        per_term: dict[str, tuple[np.ndarray, np.ndarray]] = {}
        for term, qtf in qterms.items():
            res = self._term_scores(term)
            if res is None:
                continue
            docs, s = res
            scores[docs] += qtf * s
            per_term[term] = (docs, qtf * s)
        if mask is not None:
            scores = np.where(mask, scores, 0.0)
        cand = np.flatnonzero(scores > 0)
        if cand.size == 0:
            return []
        top = cand[np.argsort(-scores[cand], kind="stable")[:k]]
        out = []
        for d in top:
            contrib = {}
            for term, (docs, s) in per_term.items():
                j = np.searchsorted(docs, d)
                if j < len(docs) and docs[j] == d:
                    contrib[term] = round(float(s[j]), 4)
            out.append((int(d), float(scores[d]), contrib))
        return out

    # ---------- persistence ----------
    def save(self, path: Path) -> None:
        with path.open("wb") as f:
            pickle.dump(self.__dict__, f, protocol=pickle.HIGHEST_PROTOCOL)

    @classmethod
    def load(cls, path: Path) -> "BM25Index":
        obj = cls()
        with path.open("rb") as f:
            obj.__dict__.update(pickle.load(f))
        return obj

    def stats(self) -> dict:
        return {"docs": self.n_docs, "terms": len(self.vocab), "avgdl": round(self.avgdl, 2),
                "postings": int(sum(len(p) for p in self.postings_docs)), "k1": self.k1, "b": self.b}
