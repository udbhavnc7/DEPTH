"""Build all indexes from the chunk store and record an index version tied to the manifest."""
from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone

from depth import config
from depth.corpus.chunk import build_chunks, load_chunks, save_chunks
from depth.index.bm25 import BM25Index
from depth.index.dense import DenseIndex, passage_text


def bm25_text(c) -> str:
    return " ".join(c.heading[-2:]) + "\n" + c.text


def build_index(rechunk: bool = True, log=print) -> dict:
    t0 = time.perf_counter()
    previous = {c.id: c.hash for c in load_chunks()} if config.CHUNKS_PATH.exists() else {}
    chunks = build_chunks(log=log) if rechunk else load_chunks()
    current = {c.id: c.hash for c in chunks}
    chunk_changes = {
        "added": sum(1 for i in current if i not in previous),
        "changed": sum(1 for i, h in current.items() if i in previous and previous[i] != h),
        "removed": sum(1 for i in previous if i not in current),
        "unchanged": sum(1 for i, h in current.items() if previous.get(i) == h),
    }
    log(f"  chunk diff vs previous build: {chunk_changes}")
    if rechunk:
        save_chunks(chunks)
    out = config.INDEX_DIR
    out.mkdir(parents=True, exist_ok=True)
    t1 = time.perf_counter()
    bm25 = BM25Index().build([bm25_text(c) for c in chunks])
    bm25.save(out / "bm25.pkl")
    t2 = time.perf_counter()
    dense = DenseIndex().build([passage_text(c.heading, c.text) for c in chunks], [c.hash for c in chunks],
                               cache_path=out / "embedding_cache.npz", log=log)
    dense.save(out)
    t3 = time.perf_counter()
    manifest = json.loads(config.MANIFEST_PATH.read_text())
    chunk_digest = hashlib.sha256("".join(c.hash for c in chunks).encode()).hexdigest()[:12]
    meta = {
        "index_version": f"{manifest['manifest_hash'][:8]}-{chunk_digest}",
        "manifest_hash": manifest["manifest_hash"],
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chunks": len(chunks),
        "chunk_changes": chunk_changes,
        "embedded_chunks": dense.embedded_count,
        "embed_model": dense.model_name,
        "bm25": bm25.stats(),
        "timings_s": {"chunking": round(t1 - t0, 2), "bm25": round(t2 - t1, 2), "dense": round(t3 - t2, 2)},
        "size_bytes": {p.name: p.stat().st_size for p in out.iterdir() if p.is_file()},
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    log(f"  index {meta['index_version']} built: {meta['timings_s']}")
    return meta
