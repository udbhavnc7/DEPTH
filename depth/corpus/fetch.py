"""Allowlisted documentation fetcher. Only URLs built from the allowlist template are requested,
redirects are never followed, and every snapshot is recorded with its SHA-256 in the manifest."""
from __future__ import annotations

import hashlib
import json
import os
import re
import time
from datetime import datetime, timezone

import requests

from depth import config

USER_AGENT = "DEPTH-research-crawler/0.1 (+offline evaluation of documentation retrieval)"


def allowed_urls(allowlist: dict) -> list[tuple[str, str, str]]:
    return [
        (v, p, allowlist["url_template"].format(version=v, page=p))
        for v in allowlist["versions"]
        for p in allowlist["pages"]
    ]


def is_allowed(url: str, allowlist: dict) -> bool:
    return url in {u for _, _, u in allowed_urls(allowlist)}


def _release_label(html: str) -> str | None:
    m = re.search(r"PostgreSQL (\d+(?:\.\d+)?) Documentation", html)
    return m.group(1) if m else None


def fetch_all(delay: float = 0.4, force: bool = False, log=print) -> dict:
    allowlist = config.load_allowlist()
    previous = json.loads(config.MANIFEST_PATH.read_text()) if config.MANIFEST_PATH.exists() else {}
    prev_docs = {(d["version"], d["page"]): d for d in previous.get("documents", [])}
    session = requests.Session()
    session.headers["User-Agent"] = USER_AGENT
    docs = []
    for version, page, url in allowed_urls(allowlist):
        raw_path = config.RAW_DIR / version / f"{page}.html"
        prev = prev_docs.get((version, page))
        prev_valid = bool(prev and prev.get("sha256") and raw_path.exists()
                          and hashlib.sha256(raw_path.read_bytes()).hexdigest() == prev["sha256"])
        if not force and prev_valid:
            docs.append(prev)
            continue
        try:
            resp = session.get(url, allow_redirects=False, timeout=30)
            transient = resp.status_code == 429 or resp.status_code >= 500
            reason = f"HTTP {resp.status_code}"
        except requests.RequestException as exc:
            resp, transient, reason = None, True, type(exc).__name__
        if transient:
            # A temporary server/network failure is not evidence the page was removed.
            if prev_valid:
                log(f"  kept previous snapshot of {version}/{page}: {reason}")
                docs.append(prev)
                time.sleep(delay)
                continue
            if resp is None:
                raise RuntimeError(f"could not fetch {url}: {reason}")
        entry = {"version": version, "page": page, "url": url, "status": resp.status_code,
                 "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds")}
        if resp.status_code == 200:
            raw_path.parent.mkdir(parents=True, exist_ok=True)
            tmp = raw_path.with_suffix(".part")
            tmp.write_bytes(resp.content)
            os.replace(tmp, raw_path)
            entry["sha256"] = hashlib.sha256(resp.content).hexdigest()
            entry["bytes"] = len(resp.content)
            entry["release"] = _release_label(resp.text)
            log(f"  fetched {version}/{page} ({len(resp.content)//1024} KiB)")
        else:
            entry["sha256"] = None
            log(f"  skipped {version}/{page}: HTTP {resp.status_code}")
        docs.append(entry)
        time.sleep(delay)
    manifest = {
        "source": allowlist["source"],
        "license": allowlist["license"],
        "url_template": allowlist["url_template"],
        "versions": allowlist["versions"],
        "documents": docs,
    }
    manifest["manifest_hash"] = manifest_hash(manifest)
    manifest["changes"] = diff_documents(prev_docs, docs)
    config.MANIFEST_PATH.write_text(json.dumps(manifest, indent=1) + "\n")
    return manifest


def manifest_hash(manifest: dict) -> str:
    h = hashlib.sha256()
    for d in sorted(manifest["documents"], key=lambda d: (d["version"], d["page"])):
        h.update(f"{d['version']}|{d['page']}|{d.get('sha256')}\n".encode())
    return h.hexdigest()[:16]


def diff_documents(prev: dict, docs: list[dict]) -> dict:
    """Which allowlisted documents were added, changed (new SHA-256) or became unavailable."""
    out = {"added": [], "changed": [], "removed": []}
    for d in docs:
        key = (d["version"], d["page"])
        old = prev.get(key)
        name = f"{d['version']}/{d['page']}"
        if old is None or (old.get("sha256") is None and d.get("sha256")):
            if d.get("sha256"):
                out["added"].append(name)
        elif d.get("sha256") is None and old.get("sha256"):
            out["removed"].append(name)
        elif d.get("sha256") != old.get("sha256"):
            out["changed"].append(name)
    return out
