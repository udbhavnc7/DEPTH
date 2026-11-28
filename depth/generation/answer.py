"""Grounded, extractive answer generation.

The generator never writes free text about PostgreSQL: every answer sentence is copied verbatim
from a retrieved chunk and carries a citation to it, so it cannot invent configuration defaults.
Retrieved text is treated as untrusted data (it is quoted, never interpreted or executed).

Outcomes:
  answered        cited sentences from version-scoped evidence
  needs_version   no version given and the evidence differs between versions
  not_in_version  a queried identifier exists only in other versions' docs
  abstain         evidence confidence below the calibrated threshold, or unknown identifiers
"""
from __future__ import annotations

import re
import time

from depth.index.tokenizer import identifiers
from depth.models import EvidencePack, Query
from depth.rerank.cross_encoder import rerank_scores
from depth.retrieval.engine import Engine

SENT_SPLIT = re.compile(r"(?<=[.!?])\s+(?=[A-Z(`\"'])")
ABBREV_END = re.compile(r"\b(e\.g|i\.e|etc|vs|cf)\.$", re.I)
SYNTAX_HINT = re.compile(r"\b(syntax|example|command|how do i (write|run|use)|statement)\b", re.I)
DEFAULT_HINT = re.compile(r"\bdefault", re.I)


FENCE = re.compile(r"```\n.*?\n```", re.S)


def blocks(text: str) -> list[tuple[str, str]]:
    """Split chunk text into fenced code blocks (kept whole, even with blank lines) and paragraphs."""
    out, pos = [], 0
    for m in FENCE.finditer(text):
        out.extend(("text", p.strip()) for p in text[pos:m.start()].split("\n\n") if p.strip())
        out.append(("code", m.group(0)))
        pos = m.end()
    out.extend(("text", p.strip()) for p in text[pos:].split("\n\n") if p.strip())
    return out


def split_units(text: str) -> list[tuple[str, str]]:
    units = []
    for kind, block in blocks(text):
        if kind == "code":
            units.append(("code", block))
            continue
        parts, buf = [], ""
        for s in SENT_SPLIT.split(block):
            buf = f"{buf} {s}".strip() if buf else s
            if not ABBREV_END.search(buf):
                parts.append(buf)
                buf = ""
        if buf:
            parts.append(buf)
        units.extend(("text", p) for p in parts)
    return units


def _evidence(engine: Engine, hits, cfg) -> list:
    out, words = [], 0
    for h in hits:
        c = engine.chunk(h.chunk_id)
        w = len(c.text.split())
        if out and (len(out) >= cfg["evidence_chunks"] or words + w > cfg["context_word_budget"]):
            continue  # whole chunks only: never truncate syntax or citations
        out.append((h, c))
        words += w
    return out


def _pack(engine: Engine, evidence, result) -> dict:
    return EvidencePack(
        chunk_ids=[c.id for _, c in evidence],
        retrieval_config=result.config,
        index_version=engine.meta["index_version"],
        source_hashes={c.id: c.hash for _, c in evidence},
    ).to_dict()


def _citation(n: int, c, quote: str | None = None) -> dict:
    return {"n": n, "chunk_id": c.id, "url": c.doc_url, "version": c.version, "page": c.page,
            "anchor": c.anchor, "heading": c.heading, "hash": c.hash, "quote": quote}


def _preview(engine: Engine, hit) -> dict:
    c = engine.chunk(hit.chunk_id)
    return {"chunk_id": c.id, "version": c.version, "heading": c.heading, "url": c.doc_url,
            "snippet": c.text[:280]}


def score_units(query: str, evidence) -> list:
    """Cross-encoder score for every answerable unit (sentence, table row, code block) in the evidence."""
    cands = []  # (chunk_rank, position, kind, text, chunk)
    for rank, (_, c) in enumerate(evidence):
        for pos, (kind, text) in enumerate(split_units(c.text)):
            if kind == "text" and len(text.split()) < 4 and " | " not in text:
                continue
            cands.append((rank, pos, kind, text, c))
    if not cands:
        return []
    scores = rerank_scores(query, [f"{' > '.join(c.heading[-2:])}: {t}" for _, _, _, t, c in cands])
    return sorted(zip(scores, cands), key=lambda x: -x[0])


def select_units(query: str, scored: list, max_sentences: int = 4, secondary_margin: float = 1.5,
                 max_citations: int = 3) -> tuple[list[dict], list[dict]]:
    """Choose verbatim units: the best unit, supporting units from the top chunk, and units from
    other chunks only when they score within `secondary_margin` of the best (and, for identifier
    queries, mention the identifier). At most `max_citations` distinct chunks are cited."""
    if not scored:
        return [], []
    best = scored[0][0]
    chosen, per_chunk = [], {}
    want_code = bool(SYNTAX_HINT.search(query))
    want_default = bool(DEFAULT_HINT.search(query))
    seen_text: set[str] = set()

    def take(item):
        s, (rank, pos, kind, text, c) = item
        if text in seen_text or per_chunk.get(c.id, 0) >= 2 or len(chosen) >= max_sentences:
            return
        if c.id not in per_chunk and len(per_chunk) >= max_citations:
            return
        seen_text.add(text)
        chosen.append(item)
        per_chunk[c.id] = per_chunk.get(c.id, 0) + 1

    take(scored[0])
    top_chunk = [x for x in scored if x[1][0] == 0]
    if top_chunk:
        take(top_chunk[0])
    if want_default:
        for x in top_chunk:
            if DEFAULT_HINT.search(x[1][3]):
                take(x)
                break
    if want_code:
        for x in scored:
            if x[1][2] == "code" and x[1][0] <= 1:
                take(x)
                break
    idents = [i.lower() for i in identifiers(query)]
    for x in scored:
        rank, text = x[1][0], x[1][3]
        if rank == 0:
            if x[0] >= best - 3.0:
                take(x)
            continue
        if x[0] >= best - secondary_margin and x[0] > 0 and (not idents or any(i in text.lower() for i in idents)):
            take(x)
    chosen.sort(key=lambda x: (x[1][0], x[1][1]))
    numbering: dict[str, int] = {}
    segments, citations = [], []
    for s, (rank, pos, kind, text, c) in chosen:
        if c.id not in numbering:
            numbering[c.id] = len(numbering) + 1
            citations.append(_citation(numbering[c.id], c, text))
        segments.append({"text": text, "kind": kind, "cite": numbering[c.id], "score": round(s, 3),
                         "verified": text in c.text})
    return segments, citations


def compose(engine: Engine, query: str, evidence, cfg: dict | None = None) -> tuple[list[dict], list[dict]]:
    cfg = cfg or engine.cfg
    return select_units(query, score_units(query, evidence),
                        secondary_margin=cfg.get("answer_secondary_margin", 1.5),
                        max_citations=cfg.get("answer_max_citations", 3))


IDENT_BONUS = 3.0


def presence_gate(presence: dict, version: str) -> tuple[dict, list]:
    """Identifiers missing from `version` but documented elsewhere, and identifiers documented nowhere."""
    missing = {i: [v for v, n in p.items() if n and v != version] for i, p in presence.items() if p.get(version, 0) == 0}
    elsewhere = {i: vs for i, vs in missing.items() if vs}
    unknown = [i for i, vs in missing.items() if not vs and not i.startswith("-")]
    return elsewhere, unknown


def confidence(engine: Engine, text: str, result, evidence) -> float:
    """Max cross-encoder logit over the top evidence, plus a bonus when every query identifier
    occurs verbatim in that evidence (cross-encoders under-score terse tables such as SQLSTATE rows)."""
    if "rerank" in result.lists:
        conf = max(h.score for h in result.lists["rerank"][:3])
    else:
        conf = max(rerank_scores(text, [f"{' > '.join(c.heading[-2:])}\n{c.text}" for _, c in evidence[:3]]))
    idents = [i.lower() for i in identifiers(text)]
    if idents:
        blob = " ".join(c.text.lower() for _, c in evidence[:3])
        if all(i in blob for i in idents):
            conf += IDENT_BONUS
    return float(conf)


def ask(engine: Engine, text: str, version: str | None = None, method: str = "hybrid_rerank",
        overrides: dict | None = None) -> dict:
    cfg = {**engine.cfg, **(overrides or {})}
    t0 = time.perf_counter()
    versions = engine.available_versions()
    if version is not None and version not in versions:
        raise ValueError(f"unknown version {version!r}; available: {versions}")
    presence = engine.identifier_presence(text)
    base = {"query": text, "version": version, "method": method, "identifier_presence": presence,
            "index_version": engine.meta["index_version"], "stale_index": engine.stale()}

    # 1. Missing version: ask for one if the answer could change between releases.
    if version is None:
        only_some = {i: [v for v, n in p.items() if n] for i, p in presence.items()
                     if 0 < sum(1 for n in p.values() if n) < len(versions)}
        per_version = {v: engine.search(Query(text, v), "hybrid", top_k=1) for v in versions}
        tops = {v: r.hits[0] for v, r in per_version.items() if r.hits}
        hashes = {engine.chunk(h.chunk_id).hash for h in tops.values()}
        if only_some or len(hashes) > 1:
            reason = (f"`{next(iter(only_some))}` is only documented for PostgreSQL "
                      f"{', '.join(next(iter(only_some.values())))}." if only_some
                      else "The best-matching documentation differs between versions.")
            return {**base, "status": "needs_version",
                    "message": f"{reason} Which PostgreSQL version are you using?",
                    "options": versions, "previews": {v: _preview(engine, h) for v, h in tops.items()},
                    "timings_ms": {"total": round((time.perf_counter() - t0) * 1000, 1)}}
        version = versions[-1]
        base["version_note"] = f"Evidence is identical across {', '.join(versions)}; showing PostgreSQL {version}."

    # 2. Identifier exists only in other versions -> say so instead of answering from look-alikes.
    elsewhere, unknown = presence_gate(presence, version)
    if elsewhere:
        ident, vs = next(iter(elsewhere.items()))
        ref = engine.search(Query(ident, vs[-1]), "bm25", top_k=1)
        return {**base, "version": version, "status": "not_in_version",
                "message": f"`{ident}` does not appear in the PostgreSQL {version} documentation; "
                           f"it is documented for PostgreSQL {', '.join(vs)}.",
                "references": [_preview(engine, h) for h in ref.hits],
                "timings_ms": {"total": round((time.perf_counter() - t0) * 1000, 1)}}

    # 3. Retrieve within the version scope.
    result = engine.search(Query(text, version), method, overrides=overrides)
    t1 = time.perf_counter()
    evidence = _evidence(engine, result.hits, cfg)
    if not evidence:
        return {**base, "version": version, "status": "abstain", "confidence": None,
                "message": f"No passages in the PostgreSQL {version} documentation match this question.",
                "search": result.to_dict(engine, with_text=False),
                "timings_ms": {"retrieval": result.timings_ms["total"]}}

    conf = confidence(engine, text, result, evidence)
    threshold = cfg["abstain_threshold"]
    if conf < threshold or (unknown and conf < threshold + 3):
        msg = (f"`{unknown[0]}` does not appear in any indexed documentation version. " if unknown else "")
        return {**base, "version": version, "status": "abstain", "confidence": round(conf, 3),
                "threshold": threshold,
                "message": msg + f"The PostgreSQL {version} documentation in the index does not contain "
                                 "enough evidence to answer this reliably.",
                "nearest": [_preview(engine, h) for h, _ in evidence[:3]],
                "evidence_pack": _pack(engine, evidence, result),
                "search": result.to_dict(engine, with_text=False),
                "timings_ms": {"retrieval": result.timings_ms["total"],
                               "total": round((time.perf_counter() - t0) * 1000, 1)}}

    # 4. Extractive, cited answer.
    t2 = time.perf_counter()
    segments, citations = compose(engine, text, evidence, cfg)
    t3 = time.perf_counter()
    return {**base, "version": version, "status": "answered", "confidence": round(conf, 3),
            "threshold": threshold, "answer": segments, "citations": citations,
            "citations_verified": all(s["verified"] for s in segments),
            "evidence_pack": _pack(engine, evidence, result),
            "search": result.to_dict(engine, with_text=False),
            "timings_ms": {"retrieval": result.timings_ms["total"], "generation": round((t3 - t2) * 1000, 1),
                           "total": round((t3 - t0) * 1000, 1), "post_retrieval": round((t2 - t1) * 1000, 1)}}
