"""Build all indexes from the chunk store and record an index version tied to the manifest."""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from datetime import datetime, timezone

from depth import config
from depth.corpus.chunk import build_chunks, load_chunks, save_chunks
from depth.index.bm25 import BM25Index
from depth.index.dense import DenseIndex, cache_path_for, passage_hash, passage_text


def bm25_text(c) -> str:
    return " ".join(c.heading[-2:]) + "\n" + c.text


def digest(chunks) -> str:
    return hashlib.sha256("".join(c.id + c.hash for c in chunks).encode()).hexdigest()[:12]


def build_index(rechunk: bool = True, log=print) -> dict:
    t0 = time.perf_counter()
    # Read the manifest once so the index is stamped with the snapshot it was actually built from.
    manifest = json.loads(config.MANIFEST_PATH.read_text())
    previous = {c.id: c.hash for c in load_chunks()} if config.CHUNKS_PATH.exists() else {}
    chunks = build_chunks(log=log, manifest=manifest) if rechunk else load_chunks()
    current = {c.id: c.hash for c in chunks}
    chunk_changes = {
        "added": sum(1 for i in current if i not in previous),
        "changed": sum(1 for i, h in current.items() if i in previous and previous[i] != h),
        "removed": sum(1 for i in previous if i not in current),
        "unchanged": sum(1 for i, h in current.items() if previous.get(i) == h),
    }
    log(f"  chunk diff vs previous build: {chunk_changes}")
    # Build into a sibling directory and swap it in at the end, so an interrupted build never
    # leaves chunks, BM25 and dense artifacts from different snapshots side by side.
    final = config.INDEX_DIR
    out = final.parent / (final.name + ".tmp")
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    save_chunks(chunks, out / "chunks.jsonl")
    t1 = time.perf_counter()
    bm25 = BM25Index().build([bm25_text(c) for c in chunks])
    bm25.save(out / "bm25.pkl")
    t2 = time.perf_counter()
    passages = [passage_text(c.heading, c.text) for c in chunks]
    dense = DenseIndex()
    dense.build(passages, [passage_hash(p) for p in passages], cache_path=cache_path_for(dense.model_name), log=log)
    dense.save(out)
    t3 = time.perf_counter()
    chunk_digest = digest(chunks)
    meta = {
        "index_version": f"{manifest['manifest_hash'][:8]}-{chunk_digest}",
        "manifest_hash": manifest["manifest_hash"],
        "built_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "chunks": len(chunks),
        "chunk_digest": chunk_digest,
        "chunk_changes": chunk_changes,
        "embedded_chunks": dense.embedded_count,
        "embed_model": dense.model_name,
        "bm25": bm25.stats(),
        "timings_s": {"chunking": round(t1 - t0, 2), "bm25": round(t2 - t1, 2), "dense": round(t3 - t2, 2)},
        "size_bytes": {p.name: p.stat().st_size for p in out.iterdir() if p.is_file()},
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=1))
    old = final.parent / (final.name + ".old")
    shutil.rmtree(old, ignore_errors=True)
    if final.exists():
        final.rename(old)
    out.rename(final)
    shutil.rmtree(old, ignore_errors=True)
    log(f"  index {meta['index_version']} built: {meta['timings_s']}")
    return meta
