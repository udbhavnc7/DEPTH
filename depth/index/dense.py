"""Dense embedding store with exact inner-product search (normalized vectors = cosine).

Embeddings are cached by (model, chunk hash) so re-indexing only embeds changed chunks.
Search is exact: NumPy matmul over the version-filtered rows (or a per-version FAISS
IndexFlatIP when ``backend='faiss'``). ANN is deliberately not used at this corpus size."""
from __future__ import annotations

import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path

import numpy as np

from depth import config


@lru_cache(maxsize=2)
def get_model(name: str = config.EMBED_MODEL):
    from sentence_transformers import SentenceTransformer

    return SentenceTransformer(name, device="cpu")


def passage_text(heading: list[str], text: str) -> str:
    return " > ".join(heading) + "\n" + text


def passage_hash(text: str) -> str:
    return hashlib.sha256(text.encode()).hexdigest()[:20]


def cache_path_for(model_name: str) -> Path:
    """One cache file per embedding model, so vectors from different models never mix."""
    return config.EMBED_CACHE_DIR / (re.sub(r"[^A-Za-z0-9._-]+", "__", model_name) + ".npz")


class DenseIndex:
    def __init__(self, model_name: str = config.EMBED_MODEL):
        self.model_name = model_name
        self.matrix = np.zeros((0, 0), dtype=np.float32)
        self._faiss: dict[tuple, object] = {}
        self.embedded_count = 0

    def build(self, texts: list[str], hashes: list[str], cache_path: Path | None = None,
              batch_size: int = 32, log=print) -> "DenseIndex":
        cache: dict[str, np.ndarray] = {}
        if cache_path and cache_path.exists():
            data = np.load(cache_path, allow_pickle=False)
            if str(data["model"]) == self.model_name:
                cache = dict(zip(data["hashes"].tolist(), data["vectors"]))
        todo = [i for i, h in enumerate(hashes) if h not in cache]
        self.embedded_count = len(todo)
        log(f"  dense: {len(hashes) - len(todo)} cached, embedding {len(todo)} chunks with {self.model_name}")
        if todo:
            vecs = get_model(self.model_name).encode(
                [texts[i] for i in todo], batch_size=batch_size, normalize_embeddings=True,
                show_progress_bar=False, convert_to_numpy=True)
            for i, v in zip(todo, vecs):
                cache[hashes[i]] = v.astype(np.float32)
        self.matrix = np.stack([cache[h] for h in hashes]).astype(np.float32)
        if cache_path:
            cache_path.parent.mkdir(parents=True, exist_ok=True)
            keep = set(hashes)
            hs = [h for h in cache if h in keep]
            np.savez(cache_path, model=np.array(self.model_name), hashes=np.array(hs),
                     vectors=np.stack([cache[h] for h in hs]))
        return self

    def embed_query(self, query: str) -> np.ndarray:
        return get_model(self.model_name).encode(
            config.EMBED_QUERY_PREFIX + query, normalize_embeddings=True, convert_to_numpy=True
        ).astype(np.float32)

    def search(self, qvec: np.ndarray, mask: np.ndarray | None = None, k: int = 50,
               backend: str = "numpy") -> list[tuple[int, float]]:
        rows = np.flatnonzero(mask) if mask is not None else np.arange(len(self.matrix))
        if rows.size == 0:
            return []
        if backend == "faiss":
            return self._faiss_search(qvec, rows, k)
        scores = self.matrix[rows] @ qvec
        k = min(k, rows.size)
        part = np.argpartition(-scores, k - 1)[:k]
        order = part[np.argsort(-scores[part], kind="stable")]
        return [(int(rows[i]), float(scores[i])) for i in order]

    def _faiss_search(self, qvec, rows, k):
        import faiss

        key = (rows.size, int(rows[0]), int(rows[-1]))
        index = self._faiss.get(key)
        if index is None:
            index = faiss.IndexFlatIP(self.matrix.shape[1])
            index.add(self.matrix[rows])
            self._faiss[key] = index
        scores, idx = index.search(qvec[None, :], min(k, rows.size))
        return [(int(rows[i]), float(s)) for i, s in zip(idx[0], scores[0]) if i >= 0]

    def save(self, path: Path) -> None:
        np.save(path / "dense.npy", self.matrix)
        (path / "dense.json").write_text(json.dumps({"model": self.model_name, "dim": int(self.matrix.shape[1])}))

    @classmethod
    def load(cls, path: Path) -> "DenseIndex":
        meta = json.loads((path / "dense.json").read_text())
        obj = cls(meta["model"])
        obj.matrix = np.load(path / "dense.npy")
        return obj
