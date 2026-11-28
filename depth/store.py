"""SQLite persistence for query traces and saved results."""
from __future__ import annotations

import json
import sqlite3
import uuid
from datetime import datetime, timezone

from depth import config

SCHEMA = """
CREATE TABLE IF NOT EXISTS traces (
  id TEXT PRIMARY KEY, created_at TEXT, kind TEXT, query TEXT, version TEXT, method TEXT,
  index_version TEXT, payload TEXT);
CREATE TABLE IF NOT EXISTS saved (
  id TEXT PRIMARY KEY, trace_id TEXT REFERENCES traces(id), note TEXT, created_at TEXT);
"""


def _conn() -> sqlite3.Connection:
    config.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(config.DB_PATH)
    conn.executescript(SCHEMA)
    return conn


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def save_trace(kind: str, query: str, version: str | None, method: str, index_version: str, payload: dict) -> str:
    tid = uuid.uuid4().hex[:12]
    with _conn() as c:
        c.execute("INSERT INTO traces VALUES (?,?,?,?,?,?,?,?)",
                  (tid, now(), kind, query, version, method, index_version, json.dumps(payload)))
    return tid


def get_trace(tid: str) -> dict | None:
    with _conn() as c:
        row = c.execute("SELECT id, created_at, kind, query, version, method, index_version, payload "
                        "FROM traces WHERE id=?", (tid,)).fetchone()
    if not row:
        return None
    keys = ["id", "created_at", "kind", "query", "version", "method", "index_version"]
    return {**dict(zip(keys, row[:7])), "payload": json.loads(row[7])}


def save_result(trace_id: str, note: str = "") -> str:
    sid = uuid.uuid4().hex[:12]
    with _conn() as c:
        c.execute("INSERT INTO saved VALUES (?,?,?,?)", (sid, trace_id, note, now()))
    return sid


def list_saved(limit: int = 50) -> list[dict]:
    with _conn() as c:
        rows = c.execute("SELECT s.id, s.trace_id, s.note, s.created_at, t.query, t.version, t.kind "
                         "FROM saved s JOIN traces t ON t.id = s.trace_id ORDER BY s.created_at DESC LIMIT ?",
                         (limit,)).fetchall()
    keys = ["id", "trace_id", "note", "created_at", "query", "version", "kind"]
    return [dict(zip(keys, r)) for r in rows]
