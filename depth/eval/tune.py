"""Tune fusion and abstention settings on the dev split only; writes config/retrieval.json."""
from __future__ import annotations

import itertools
import json

from depth import config
from depth.eval.runner import eval_retrieval, load_questions
from depth.generation.answer import _evidence, confidence, presence_gate, score_units, select_units
from depth.models import Query
from depth.retrieval.engine import get_engine


def _ndcg(engine, qs, method, overrides):
    return eval_retrieval(engine, qs, method, overrides)["summary"]["ndcg@10"]["mean"]


MAX_FALSE_ABSTENTION = 0.15


def tune(quick: bool = False, abstain_only: bool = False, answers_only: bool = False, log=print) -> dict:
    engine = get_engine()
    dev = load_questions("dev")
    if abstain_only or answers_only:
        best = json.loads(config.RETRIEVAL_CONFIG_PATH.read_text())
        best.update(calibrate_abstention(engine, dev, best, log) if abstain_only else tune_answers(engine, dev, best, log))
        config.RETRIEVAL_CONFIG_PATH.write_text(json.dumps(best, indent=1) + "\n")
        engine.cfg = config.load_retrieval_config()
        return best
    best: dict = {}
    grid_k = [10, 30, 60] if quick else [5, 10, 20, 30, 60, 100]
    grid_depth = [20, 50] if quick else [20, 50, 100]
    scores = {}
    for k, depth in itertools.product(grid_k, grid_depth):
        scores[(k, depth)] = _ndcg(engine, dev, "hybrid", {"rrf_k": k, "candidate_depth": depth})
        log(f"  hybrid rrf_k={k:<3} depth={depth:<3} NDCG@10={scores[(k, depth)]:.4f}")
    (k, depth), s = max(scores.items(), key=lambda x: (x[1], -x[0][0]))
    best.update(rrf_k=k, candidate_depth=depth)
    log(f"  -> rrf_k={k} candidate_depth={depth} ({s:.4f})")

    weights = {"hybrid": {"bm25": 1.0, "dense": 1.0}, "lexical": {"bm25": 1.0, "dense": 1.0},
               "semantic": {"bm25": 1.0, "dense": 1.0}}
    for route, minor in (("lexical", "dense"), ("semantic", "bm25")):
        major = "bm25" if minor == "dense" else "dense"
        res = {}
        for w in ([0.25, 0.5, 1.0] if quick else [0.0, 0.25, 0.5, 0.75, 1.0]):
            rw = {**weights, route: {major: 1.0, minor: w}}
            res[w] = _ndcg(engine, dev, "adaptive", {**best, "route_weights": rw})
            log(f"  adaptive {route} {minor}_weight={w} NDCG@10={res[w]:.4f}")
        w = max(res, key=lambda x: (res[x], x))
        weights[route] = {major: 1.0, minor: w}
    best["route_weights"] = weights

    rr = {}
    for n in ([10, 20] if quick else [10, 20, 30]):
        rr[n] = _ndcg(engine, dev, "hybrid_rerank", {**best, "rerank_n": n})
        log(f"  hybrid_rerank rerank_n={n} NDCG@10={rr[n]:.4f}")
    best["rerank_n"] = max(rr, key=lambda n: (round(rr[n], 3), -n))

    best.update(calibrate_abstention(engine, dev, best, log))
    best.update(tune_answers(engine, dev, best, log))

    config.RETRIEVAL_CONFIG_PATH.parent.mkdir(exist_ok=True)
    config.RETRIEVAL_CONFIG_PATH.write_text(json.dumps(best, indent=1) + "\n")
    engine.cfg = config.load_retrieval_config()
    return best


def calibrate_abstention(engine, dev: list[dict], best: dict, log=print) -> dict:
    """Pick the abstention threshold on dev questions that reach the confidence check (questions
    stopped earlier by the identifier presence gate are excluded). Objective: balanced accuracy,
    subject to a false-abstention rate on answerable questions of at most MAX_FALSE_ABSTENTION;
    ties go to the lower threshold (prefer answering with citations)."""
    pos, neg = [], []
    cfg = {**engine.cfg, **best}
    for q in dev:
        if q["version"] is None:
            continue
        elsewhere, _ = presence_gate(engine.identifier_presence(q["question"]), q["version"])
        if elsewhere:
            continue
        r = engine.search(Query(q["question"], q["version"]), "hybrid_rerank", overrides=best)
        ev = _evidence(engine, r.hits, cfg)
        if not ev:
            continue
        c = confidence(engine, q["question"], r, ev)
        (pos if q["answerable"] else neg).append(c)

    def rates(t):
        fa = sum(c < t for c in pos) / max(1, len(pos))
        tnr = sum(c < t for c in neg) / max(1, len(neg))
        return fa, tnr

    cands = sorted(set(pos + neg)) or [0.0]
    ok = [t for t in cands if rates(t)[0] <= MAX_FALSE_ABSTENTION] or [cands[0]]
    t = max(ok, key=lambda t: (round((1 - rates(t)[0] + rates(t)[1]) / 2, 4), -t))
    fa, tnr = rates(t)
    log(f"  abstain_threshold={t - 1e-3:.3f} false_abstention={fa:.3f} negative_recall={tnr:.3f} "
        f"(pos={len(pos)}, neg={len(neg)})")
    return {"abstain_threshold": round(float(t) - 1e-3, 3),
            "abstain_calibration": {"dev_answerable": len(pos), "dev_negative": len(neg),
                                    "max_false_abstention": MAX_FALSE_ABSTENTION,
                                    "dev_false_abstention": round(fa, 4), "dev_negative_recall": round(tnr, 4)}}


def tune_answers(engine, dev: list[dict], best: dict, log=print) -> dict:
    """Pick the answer-selection margin and citation cap that maximise cited-section F1 against the
    dev judgments (precision of citations vs coverage of gold sections)."""
    cfg = {**engine.cfg, **best}
    cached = []
    for q in dev:
        if not q["gold"] or q["version"] is None:
            continue
        r = engine.search(Query(q["question"], q["version"]), "hybrid_rerank", overrides=best)
        ev = _evidence(engine, r.hits, cfg)
        cached.append((q, score_units(q["question"], ev)))
    results = {}
    for margin in (0.5, 1.0, 1.5, 2.5):
        for cap in (1, 2, 3):
            f1s = []
            for q, scored in cached:
                gold = {g["anchor"] for g in q["gold"]}
                _, cites = select_units(q["question"], scored, secondary_margin=margin, max_citations=cap)
                cited = {c["anchor"] for c in cites}
                tp = len(cited & gold)
                p = tp / len(cited) if cited else 0.0
                rc = tp / len(gold)
                f1s.append(2 * p * rc / (p + rc) if p + rc else 0.0)
            results[(margin, cap)] = sum(f1s) / len(f1s)
            log(f"  answers margin={margin} max_citations={cap} cited-section F1={results[(margin, cap)]:.4f}")
    (margin, cap), f1 = max(results.items(), key=lambda x: (round(x[1], 4), x[0][1], x[0][0]))
    log(f"  -> answer_secondary_margin={margin} answer_max_citations={cap} (F1 {f1:.4f})")
    return {"answer_secondary_margin": margin, "answer_max_citations": cap}
