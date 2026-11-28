"""Offline benchmark: retrieval baselines (B0..E4) and grounded-answer behaviour."""
from __future__ import annotations

import json
import time
from collections import defaultdict
from datetime import datetime, timezone

from depth import config
from depth.eval import metrics as M
from depth.generation.answer import _evidence, ask, compose
from depth.models import Query
from depth.retrieval.engine import BASELINE_LABELS, Engine

K = 10


def load_questions(split: str = "test") -> list[dict]:
    qs = [json.loads(line) for line in config.QUESTIONS_PATH.read_text().splitlines() if line.strip()]
    return qs if split == "all" else [q for q in qs if q["split"] == split]


def _hit_dicts(engine: Engine, hits) -> list[dict]:
    out = []
    for h in hits:
        c = engine.chunk(h.chunk_id)
        out.append({"chunk_id": c.id, "version": c.version, "page": c.page, "anchor": c.anchor, "score": h.score})
    return out


def eval_retrieval(engine: Engine, qs: list[dict], method: str, overrides: dict | None = None) -> dict:
    per_q, lat, violations, checked = [], [], 0, 0
    for q in qs:
        if q["version"] is None:
            continue
        r = engine.search(Query(q["question"], q["version"]), method, top_k=K, overrides=overrides)
        hits = _hit_dicts(engine, r.hits)
        violations += M.version_violations(hits, q["version"])
        checked += len(hits)
        lat.append(r.timings_ms["total"])
        if not q["gold"]:
            continue
        g = M.judged(hits, q)
        per_q.append({"id": q["id"], "category": q["category"], "route": r.route["route"],
                      "recall@5": M.recall_at(g, q, 5), "recall@10": M.recall_at(g, q, 10),
                      "mrr@10": M.mrr_at(g, 10), "ndcg@10": M.ndcg_at(g, q, 10),
                      "top": [h["chunk_id"] for h in hits[:5]]})
    summary = {}
    for m in ("recall@5", "recall@10", "mrr@10", "ndcg@10"):
        mean, lo, hi = M.bootstrap_ci([p[m] for p in per_q])
        summary[m] = {"mean": round(mean, 4), "ci95": [round(lo, 4), round(hi, 4)]}
    cats = defaultdict(list)
    for p in per_q:
        cats[p["category"]].append(p)
    summary["by_category"] = {c: {"n": len(v), "recall@10": round(sum(x["recall@10"] for x in v) / len(v), 4),
                                  "ndcg@10": round(sum(x["ndcg@10"] for x in v) / len(v), 4)}
                              for c, v in sorted(cats.items())}
    summary["version_violation_rate"] = violations / checked if checked else 0.0
    summary["version_violations"] = violations
    summary["latency_ms"] = {"p50": round(M.percentile(lat, 50), 1), "p95": round(M.percentile(lat, 95), 1)}
    summary["n"] = len(per_q)
    return {"summary": summary, "per_query": per_q}


def eval_answers(engine: Engine, qs: list[dict], method: str = "hybrid_rerank") -> dict:
    rows = []
    for q in qs:
        t = time.perf_counter()
        r = ask(engine, q["question"], q["version"], method)
        elapsed = (time.perf_counter() - t) * 1000
        gm = M.gold_map(q)
        cites = r.get("citations", [])
        relevant = [c for c in cites if c["version"] == q["version"] and c["anchor"] in gm]
        resolves = all(c["chunk_id"] in engine.by_id and engine.chunk(c["chunk_id"]).hash == c["hash"] for c in cites)
        text = " ".join(s["text"] for s in r.get("answer", []))
        cited = {c["anchor"] for c in relevant}
        rec = len(cited) / len(gm) if gm else None
        rows.append({
            "id": q["id"], "category": q["category"], "status": r["status"], "expected": q["expected_status"],
            "status_ok": r["status"] in q["expected_status"].split("|"),
            "confidence": r.get("confidence"),
            "citations": len(cites), "citation_precision": (len(relevant) / len(cites)) if cites else None,
            "citation_recall": rec if cites else None,
            "citations_resolve": resolves, "citations_verified": r.get("citations_verified", True),
            "wrong_version_citations": sum(1 for c in cites if q["version"] and c["version"] != q["version"]),
            "expect_ok": all(e.lower() in text.lower() for e in q["expect"]) if q["expect"] and r["status"] == "answered" else None,
            "latency_ms": round(elapsed, 1), "generation_ms": r.get("timings_ms", {}).get("generation"),
        })
    ans = [x for x in rows if x["expected"] == "answered"]
    neg = [x for x in rows if x["category"] in ("unanswerable", "wrong_version")]
    prec = [x["citation_precision"] for x in rows if x["citation_precision"] is not None and x["expected"] == "answered"]
    exp = [x["expect_ok"] for x in rows if x["expect_ok"] is not None]
    exp_all = [x for x in ans if q_expect(qs, x["id"])]

    def rate(xs):
        return round(sum(xs) / len(xs), 4) if xs else None

    return {
        "method": method,
        "status_accuracy": rate([x["status_ok"] for x in rows]),
        "answered_rate_on_answerable": rate([x["status"] == "answered" for x in ans]),
        "false_abstention_rate": rate([x["status"] in ("abstain", "not_in_version") for x in ans]),
        "abstention_recall_on_negatives": rate([x["status"] in ("abstain", "not_in_version") for x in neg]),
        "clarification_rate_missing_version": rate([x["status"] == "needs_version" for x in rows if x["category"] == "missing_version"]),
        "citation_precision": rate(prec),
        "citation_recall": rate([x["citation_recall"] for x in rows if x["citation_recall"] is not None and x["expected"] == "answered"]),
        "citations_resolve_rate": rate([x["citations_resolve"] for x in rows]),
        "citations_verified_rate": rate([x["citations_verified"] for x in rows]),
        "wrong_version_citations": sum(x["wrong_version_citations"] for x in rows),
        "answer_expect_accuracy": rate([bool(x["expect_ok"]) for x in exp_all]),
        "answer_expect_n": len(exp_all),
        "latency_ms": {"p50": round(M.percentile([x["latency_ms"] for x in rows], 50), 1),
                       "p95": round(M.percentile([x["latency_ms"] for x in rows], 95), 1)},
        "generation_ms": {"p50": round(M.percentile([x["generation_ms"] for x in rows if x["generation_ms"]], 50), 1),
                          "p95": round(M.percentile([x["generation_ms"] for x in rows if x["generation_ms"]], 95), 1)},
        "by_category": {c: rate([x["status_ok"] for x in rows if x["category"] == c])
                        for c in sorted({x["category"] for x in rows})},
        "gold_evidence_upper_bound": gold_upper_bound(engine, qs),
        "rows": rows,
        "_unused": len(exp),
    }


def q_expect(qs, qid):
    return next(q for q in qs if q["id"] == qid)["expect"]


def gold_upper_bound(engine: Engine, qs: list[dict]) -> dict:
    """Answer from gold evidence only: isolates the extractive composer from retrieval errors."""
    oks = []
    for q in qs:
        if not q["expect"] or not q["gold"]:
            continue
        gold = {g["anchor"] for g in q["gold"] if g["grade"] == 2}
        chunks = [c for c in engine.chunks if c.version == q["version"] and c.anchor in gold]

        class _H:  # minimal hit shim for _evidence
            def __init__(self, cid):
                self.chunk_id = cid
        ev = _evidence(engine, [_H(c.id) for c in chunks], engine.cfg)
        segs, _ = compose(engine, q["question"], ev)
        text = " ".join(s["text"] for s in segs).lower()
        oks.append(all(e.lower() in text for e in q["expect"]))
    return {"answer_expect_accuracy": round(sum(oks) / len(oks), 4) if oks else None, "n": len(oks)}


def evaluate(engine: Engine, split: str = "test", methods: list[str] | None = None, limit: int | None = None,
             save: bool = True, answers: bool = True, log=print) -> dict:
    qs = load_questions(split)[:limit] if limit else load_questions(split)
    methods = methods or list(BASELINE_LABELS)
    report = {"split": split, "created_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
              "index": engine.meta, "config": engine.cfg, "n_questions": len(qs),
              "categories": sorted({q["category"] for q in qs}), "retrieval": {}, "per_query": {}}
    for m in methods:
        t = time.perf_counter()
        res = eval_retrieval(engine, qs, m)
        report["retrieval"][m] = {"label": BASELINE_LABELS[m], **res["summary"]}
        report["per_query"][m] = res["per_query"]
        s = res["summary"]
        log(f"  {BASELINE_LABELS[m]:>2} {m:16s} R@10={s['recall@10']['mean']:.3f} NDCG@10={s['ndcg@10']['mean']:.3f} "
            f"MRR={s['mrr@10']['mean']:.3f} viol={s['version_violations']} p95={s['latency_ms']['p95']}ms "
            f"({time.perf_counter() - t:.0f}s)")
    singles = [m for m in ("bm25", "dense") if m in report["retrieval"]]
    if singles:
        best = max(singles, key=lambda m: report["retrieval"][m]["ndcg@10"]["mean"])
        report["strongest_single"] = best
        base = [p["ndcg@10"] for p in report["per_query"][best]]
        report["vs_strongest_single"] = {
            m: M.paired_bootstrap([p["ndcg@10"] for p in report["per_query"][m]], base)
            for m in methods if m not in singles}
    if answers:
        t = time.perf_counter()
        report["answers"] = eval_answers(engine, qs)
        a = report["answers"]
        log(f"  answers: status_acc={a['status_accuracy']} cite_prec={a['citation_precision']} "
            f"abstain_recall={a['abstention_recall_on_negatives']} false_abstain={a['false_abstention_rate']} "
            f"({time.perf_counter() - t:.0f}s)")
    if save:
        config.REPORTS_DIR.mkdir(exist_ok=True)
        (config.REPORTS_DIR / "benchmark.json").write_text(json.dumps(report, indent=1))
    return report
