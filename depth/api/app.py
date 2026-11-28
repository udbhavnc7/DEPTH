"""FastAPI service: GET /api/corpora, POST /api/search, POST /api/ask, POST /api/eval (+ helpers).
Serves the built React UI from ui/dist at /."""
from __future__ import annotations

import json
import os
import threading
from collections import Counter
from typing import Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from depth import config, store
from depth.generation.answer import ask as ask_question
from depth.models import Query
from depth.retrieval.engine import BASELINE_LABELS, METHODS, get_engine

app = FastAPI(title="DEPTH", version="0.1.0",
              description="Version-aware hybrid retrieval and RAG engine for PostgreSQL docs")
# The built UI is same-origin; only the local Vite dev server needs CORS. Override with DEPTH_CORS_ORIGINS.
CORS_ORIGINS = os.environ.get("DEPTH_CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
app.add_middleware(CORSMiddleware, allow_origins=[o for o in CORS_ORIGINS if o], allow_methods=["GET", "POST"],
                   allow_headers=["Content-Type"])


class SearchRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    version: Optional[str] = None
    method: str = "hybrid"
    top_k: int = Field(10, ge=1, le=50)
    compare: bool = False  # also run bm25/dense/hybrid/hybrid_rerank for the Retrieval Lab


class AskRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    version: Optional[str] = None
    method: str = "hybrid_rerank"


class EvalRequest(BaseModel):
    split: str = "test"
    methods: list[str] = Field(default_factory=lambda: ["bm25", "dense", "hybrid"], min_length=1, max_length=len(METHODS))
    limit: Optional[int] = Field(None, ge=1, le=200)


class SaveRequest(BaseModel):
    trace_id: str
    note: str = ""


_eval_lock = threading.Lock()


def _engine():
    try:
        return get_engine()
    except FileNotFoundError as exc:
        raise HTTPException(503, f"index not built: {exc}. Run `depth build`.")


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/corpora")
def corpora():
    e = _engine()
    manifest = json.loads(config.MANIFEST_PATH.read_text())
    counts = Counter(c.version for c in e.chunks)
    pages = Counter((c.version, c.page) for c in e.chunks)
    docs = [{**d, "chunks": pages.get((d["version"], d["page"]), 0)} for d in manifest["documents"]]
    releases = {d["version"]: d.get("release") for d in manifest["documents"] if d.get("release")}
    return {
        "corpora": [{"id": "postgresql", "title": "PostgreSQL Documentation", "license": manifest["license"],
                     "versions": [{"version": v, "release": releases.get(v), "chunks": counts[v],
                                   "documents": sum(1 for d in docs if d["version"] == v and d["status"] == 200)}
                                  for v in e.available_versions()]}],
        "documents": docs,
        "index": e.meta,
        "stale": e.stale(),
        "methods": [{"id": m, "label": BASELINE_LABELS[m]} for m in METHODS],
        "config": e.cfg,
    }


@app.post("/api/search")
def search(req: SearchRequest):
    e = _engine()
    try:
        methods = ["bm25", "dense", "hybrid", "hybrid_rerank"] if req.compare else [req.method]
        results = {m: e.search(Query(req.query, req.version), m, top_k=req.top_k).to_dict(e) for m in methods}
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    payload = {"results": results, "index_version": e.meta["index_version"], "stale": e.stale()}
    payload["trace_id"] = store.save_trace("search", req.query, req.version, ",".join(methods),
                                           e.meta["index_version"], payload)
    return payload


@app.post("/api/ask")
def ask(req: AskRequest):
    e = _engine()
    if req.method not in METHODS:
        raise HTTPException(400, f"unknown method {req.method}")
    try:
        result = ask_question(e, req.query, req.version, req.method)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    result["trace_id"] = store.save_trace("ask", req.query, req.version, req.method, e.meta["index_version"], result)
    return result


@app.post("/api/eval")
def run_eval(req: EvalRequest):
    from depth.eval.runner import evaluate

    bad = [m for m in req.methods if m not in METHODS]
    if bad:
        raise HTTPException(400, f"unknown methods {bad}")
    if req.split not in ("dev", "test", "all"):
        raise HTTPException(400, "split must be dev, test or all")
    if not _eval_lock.acquire(blocking=False):
        raise HTTPException(409, "an evaluation is already running")
    try:
        return evaluate(_engine(), split=req.split, methods=list(dict.fromkeys(req.methods)), limit=req.limit,
                        save=False, answers=False)
    finally:
        _eval_lock.release()


@app.get("/api/eval/report")
def eval_report():
    path = config.REPORTS_DIR / "benchmark.json"
    if not path.exists():
        raise HTTPException(404, "no benchmark report yet; run `depth eval`")
    return json.loads(path.read_text())


@app.get("/api/chunks/{chunk_id:path}")
def get_chunk(chunk_id: str, hash: Optional[str] = None):
    e = _engine()
    if chunk_id not in e.by_id:
        raise HTTPException(404, "unknown chunk")
    c = e.chunk(chunk_id)
    if hash and hash != c.hash:
        raise HTTPException(409, "source passage changed since this answer was produced; re-run the question")
    i = e.by_id[chunk_id]
    section = [x.to_dict() for x in e.chunks if x.version == c.version and x.page == c.page and x.anchor == c.anchor]
    other = [x.id for x in e.chunks if x.version != c.version and x.page == c.page and x.anchor == c.anchor]
    neighbours = {k: e.chunks[j].id for k, j in (("prev", i - 1), ("next", i + 1))
                  if 0 <= j < len(e.chunks) and e.chunks[j].page == c.page and e.chunks[j].version == c.version}
    return {"chunk": c.to_dict(), "section": section, "other_versions": other, "neighbours": neighbours}


@app.get("/api/traces/{trace_id}")
def get_trace(trace_id: str):
    t = store.get_trace(trace_id)
    if not t:
        raise HTTPException(404, "unknown trace")
    return t


@app.post("/api/saved")
def save(req: SaveRequest):
    if not store.get_trace(req.trace_id):
        raise HTTPException(404, "unknown trace")
    return {"id": store.save_result(req.trace_id, req.note)}


@app.get("/api/saved")
def saved():
    return store.list_saved()


if config.UI_DIST.exists():
    app.mount("/assets", StaticFiles(directory=config.UI_DIST / "assets"), name="assets")
    if (config.REPORTS_DIR).exists():
        app.mount("/reports", StaticFiles(directory=config.REPORTS_DIR), name="reports")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        root = config.UI_DIST.resolve()
        f = (root / path).resolve()
        inside = f.is_relative_to(root)
        return FileResponse(f if path and inside and f.is_file() else root / "index.html")
