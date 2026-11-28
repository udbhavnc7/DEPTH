"""Paths and defaults shared across DEPTH components."""
from __future__ import annotations

import json
import os
from pathlib import Path

ROOT = Path(os.environ.get("DEPTH_ROOT", Path(__file__).resolve().parent.parent))
CORPUS_DIR = ROOT / "corpus"
ALLOWLIST_PATH = CORPUS_DIR / "allowlist.json"
MANIFEST_PATH = CORPUS_DIR / "manifest.json"
DATA_DIR = Path(os.environ.get("DEPTH_DATA", ROOT / "data"))
RAW_DIR = DATA_DIR / "raw"
INDEX_DIR = Path(os.environ.get("DEPTH_INDEX", ROOT / "index_store"))
CHUNKS_PATH = INDEX_DIR / "chunks.jsonl"
EMBED_CACHE_DIR = DATA_DIR / "embedding_cache"
DB_PATH = DATA_DIR / "depth.sqlite"
EVAL_DIR = ROOT / "eval"
QUESTIONS_PATH = EVAL_DIR / "questions.jsonl"
REPORTS_DIR = ROOT / "reports"
RETRIEVAL_CONFIG_PATH = ROOT / "config" / "retrieval.json"
UI_DIST = ROOT / "ui" / "dist"

EMBED_MODEL = os.environ.get("DEPTH_EMBED_MODEL", "BAAI/bge-small-en-v1.5")
EMBED_QUERY_PREFIX = "Represent this sentence for searching relevant passages: "
RERANK_MODEL = os.environ.get("DEPTH_RERANK_MODEL", "cross-encoder/ms-marco-MiniLM-L-6-v2")


def load_allowlist() -> dict:
    return json.loads(ALLOWLIST_PATH.read_text())


def load_retrieval_config() -> dict:
    defaults = {
        "rrf_k": 60,
        "candidate_depth": 50,
        "top_k": 10,
        "rerank_n": 20,
        "route_weights": {
            "hybrid": {"bm25": 1.0, "dense": 1.0},
            "lexical": {"bm25": 1.0, "dense": 0.5},
            "semantic": {"bm25": 0.5, "dense": 1.0},
        },
        "abstain_threshold": 0.0,
        "context_word_budget": 900,
        "evidence_chunks": 4,
        "answer_secondary_margin": 1.5,
        "answer_max_citations": 3,
    }
    if RETRIEVAL_CONFIG_PATH.exists():
        defaults.update(json.loads(RETRIEVAL_CONFIG_PATH.read_text()))
    return defaults
