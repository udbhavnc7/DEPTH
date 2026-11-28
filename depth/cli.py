"""DEPTH command-line interface."""
from __future__ import annotations

import argparse
import json
import sys

from depth.retrieval.engine import METHODS


def _print_hits(engine, result, width: int = 100) -> None:
    print(f"route={result.route['route']} method={result.method} timings={result.timings_ms}")
    for h in result.hits:
        c = engine.chunk(h.chunk_id)
        print(f"{h.rank:>3}. [{c.version}] {h.score:8.4f}  {' > '.join(c.heading[-2:])[:60]}")
        print(f"      {c.doc_url}")
        print(f"      {c.text[:width].replace(chr(10), ' ')}")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(prog="depth", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch", help="download allowlisted docs and write corpus/manifest.json")
    f.add_argument("--force", action="store_true")
    sub.add_parser("build", help="parse, chunk and build BM25 + dense indexes")
    sub.add_parser("refresh", help="re-fetch the allowlist; rebuild only if a snapshot changed "
                                   "(embeddings are reused for unchanged chunks)")
    for name in ("search", "ask"):
        s = sub.add_parser(name)
        s.add_argument("query")
        s.add_argument("--version", "-v", default=None)
        s.add_argument("--method", "-m", default="hybrid" if name == "search" else "hybrid_rerank", choices=METHODS)
        s.add_argument("--top-k", "-k", type=int, default=10)
        s.add_argument("--json", action="store_true")
    e = sub.add_parser("eval", help="run the offline benchmark")
    e.add_argument("--split", default="test", choices=["dev", "test", "all"])
    e.add_argument("--methods", nargs="+", default=METHODS)
    e.add_argument("--limit", type=int)
    t = sub.add_parser("tune", help="tune RRF k / depth / route weights / abstention on the dev split")
    t.add_argument("--quick", action="store_true")
    t.add_argument("--abstain-only", action="store_true", help="only recalibrate the abstention threshold")
    t.add_argument("--answers-only", action="store_true", help="only tune answer citation selection")
    sub.add_parser("report", help="render charts + markdown from reports/benchmark.json")
    sv = sub.add_parser("serve", help="run the API + UI")
    sv.add_argument("--host", default="127.0.0.1")
    sv.add_argument("--port", type=int, default=8000)
    args = p.parse_args(argv)

    if args.cmd == "fetch":
        from depth.corpus.fetch import fetch_all

        m = fetch_all(force=args.force)
        print(f"manifest {m['manifest_hash']}: {sum(d['status'] == 200 for d in m['documents'])} documents")
    elif args.cmd == "refresh":
        from depth.corpus.fetch import fetch_all
        from depth.index.build import build_index
        from depth import config as cfg

        m = fetch_all(force=True, log=lambda s: None)
        ch = m["changes"]
        print(f"manifest {m['manifest_hash']}: added={len(ch['added'])} changed={len(ch['changed'])} "
              f"removed={len(ch['removed'])}")
        for k in ("added", "changed", "removed"):
            for name in ch[k]:
                print(f"  {k}: {name}")
        meta_path = cfg.INDEX_DIR / "meta.json"
        indexed = json.loads(meta_path.read_text()).get("manifest_hash") if meta_path.exists() else None
        if indexed == m["manifest_hash"]:
            print("index is up to date; nothing to rebuild")
        else:
            build_index()
    elif args.cmd == "build":
        from depth.index.build import build_index

        build_index()
    elif args.cmd == "search":
        from depth.models import Query
        from depth.retrieval.engine import get_engine

        eng = get_engine()
        r = eng.search(Query(args.query, args.version), args.method, top_k=args.top_k)
        if args.json:
            print(json.dumps(r.to_dict(eng), indent=1))
        else:
            _print_hits(eng, r)
    elif args.cmd == "ask":
        from depth.generation.answer import ask
        from depth.retrieval.engine import get_engine

        r = ask(get_engine(), args.query, args.version, args.method)
        if args.json:
            print(json.dumps(r, indent=1))
        else:
            print(f"[{r['status']}] version={r.get('version')} confidence={r.get('confidence')}")
            if r.get("message"):
                print(r["message"])
            for seg in r.get("answer", []):
                print(f"  {seg['text']} [{seg['cite']}]")
            for c in r.get("citations", []):
                print(f"  [{c['n']}] PostgreSQL {c['version']} — {' > '.join(c['heading'][-2:])}\n      {c['url']}")
    elif args.cmd == "eval":
        from depth.eval.runner import evaluate
        from depth.retrieval.engine import get_engine

        rep = evaluate(get_engine(), split=args.split, methods=args.methods, limit=args.limit, save=True)
        from depth.eval.report import render

        render(rep)
    elif args.cmd == "tune":
        from depth.eval.tune import tune

        tune(quick=args.quick, abstain_only=args.abstain_only, answers_only=args.answers_only)
    elif args.cmd == "report":
        from depth.eval.report import render

        render()
    elif args.cmd == "serve":
        import uvicorn

        uvicorn.run("depth.api.app:app", host=args.host, port=args.port)
    return 0


if __name__ == "__main__":
    sys.exit(main())
