"""Render benchmark.json into Markdown + PNG charts under reports/."""
from __future__ import annotations

import json

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

from depth import config  # noqa: E402


def render(report: dict | None = None) -> None:
    out = config.REPORTS_DIR
    report = report or json.loads((out / "benchmark.json").read_text())
    ret = report["retrieval"]
    methods = list(ret)
    labels = [f"{ret[m]['label']}\n{m}" for m in methods]

    fig, ax = plt.subplots(figsize=(10, 4.2))
    width = 0.2
    for i, metric in enumerate(["recall@5", "recall@10", "mrr@10", "ndcg@10"]):
        means = [ret[m][metric]["mean"] for m in methods]
        err = [[ret[m][metric]["mean"] - ret[m][metric]["ci95"][0] for m in methods],
               [ret[m][metric]["ci95"][1] - ret[m][metric]["mean"] for m in methods]]
        ax.bar([x + i * width for x in range(len(methods))], means, width, yerr=err, capsize=2, label=metric)
    ax.set_xticks([x + 1.5 * width for x in range(len(methods))], labels, fontsize=8)
    ax.set_ylim(0, 1)
    ax.set_title(f"Retrieval quality on {report['split']} split (95% bootstrap CI)")
    ax.legend(fontsize=8, ncol=4)
    fig.tight_layout()
    fig.savefig(out / "metrics_by_method.png", dpi=130)
    plt.close(fig)

    cats = sorted({c for m in methods for c in ret[m]["by_category"]})
    grid = [[ret[m]["by_category"].get(c, {}).get("ndcg@10", 0) for c in cats] for m in methods]
    fig, ax = plt.subplots(figsize=(8, 3.6))
    im = ax.imshow(grid, vmin=0, vmax=1, cmap="viridis")
    ax.set_xticks(range(len(cats)), cats, rotation=20, fontsize=8)
    ax.set_yticks(range(len(methods)), [f"{ret[m]['label']} {m}" for m in methods], fontsize=8)
    for i, row in enumerate(grid):
        for j, v in enumerate(row):
            ax.text(j, i, f"{v:.2f}", ha="center", va="center", fontsize=7, color="white" if v < 0.6 else "black")
    ax.set_title("NDCG@10 by query category")
    fig.colorbar(im, ax=ax, fraction=0.03)
    fig.tight_layout()
    fig.savefig(out / "ndcg_by_category.png", dpi=130)
    plt.close(fig)

    fig, ax = plt.subplots(figsize=(7, 3.4))
    p50 = [ret[m]["latency_ms"]["p50"] for m in methods]
    p95 = [ret[m]["latency_ms"]["p95"] for m in methods]
    xs = range(len(methods))
    ax.bar([x - 0.2 for x in xs], p50, 0.4, label="p50")
    ax.bar([x + 0.2 for x in xs], p95, 0.4, label="p95")
    ax.set_yscale("log")
    ax.set_xticks(list(xs), labels, fontsize=8)
    ax.set_ylabel("ms (log)")
    ax.set_title("Retrieval latency per query (CPU)")
    ax.legend(fontsize=8)
    fig.tight_layout()
    fig.savefig(out / "latency.png", dpi=130)
    plt.close(fig)

    lines = [f"# DEPTH benchmark — {report['split']} split", "",
             f"Index `{report['index']['index_version']}` · {report['index']['chunks']} chunks · "
             f"embed model `{report['index']['embed_model']}` · {report['n_questions']} questions · "
             f"generated {report['created_at']}", "",
             "| | Method | Recall@5 | Recall@10 | MRR@10 | NDCG@10 | Version violations | p50 ms | p95 ms |",
             "|---|---|---|---|---|---|---|---|---|"]
    for m in methods:
        r = ret[m]
        f = lambda k: f"{r[k]['mean']:.3f} [{r[k]['ci95'][0]:.2f}, {r[k]['ci95'][1]:.2f}]"  # noqa: E731
        lines.append(f"| {r['label']} | `{m}` | {f('recall@5')} | {f('recall@10')} | {f('mrr@10')} | {f('ndcg@10')} | "
                     f"{r['version_violations']} | {r['latency_ms']['p50']} | {r['latency_ms']['p95']} |")
    if report.get("vs_strongest_single"):
        lines += ["", f"Paired bootstrap of NDCG@10 against the strongest single retriever (`{report['strongest_single']}`):", "",
                  "| Method | Mean Δ NDCG@10 | 95% CI | P(not better) |", "|---|---|---|---|"]
        for m, d in report["vs_strongest_single"].items():
            lines.append(f"| `{m}` | {d['mean_diff']:+.3f} | [{d['ci95'][0]:+.3f}, {d['ci95'][1]:+.3f}] | {d['p_not_better']:.3f} |")
    lines += ["", "## NDCG@10 by category", "", "| Method | " + " | ".join(cats) + " |", "|---|" + "---|" * len(cats)]
    for m in methods:
        lines.append(f"| `{m}` | " + " | ".join(f"{ret[m]['by_category'].get(c, {}).get('ndcg@10', 0):.3f}" for c in cats) + " |")
    if "answers" in report:
        a = report["answers"]
        lines += ["", f"## Grounded answers (`{a['method']}`)", "", "| Metric | Value |", "|---|---|"]
        for k in ("status_accuracy", "answered_rate_on_answerable", "false_abstention_rate",
                  "abstention_recall_on_negatives", "clarification_rate_missing_version", "citation_precision",
                  "citation_recall",
                  "citations_resolve_rate", "citations_verified_rate", "wrong_version_citations",
                  "answer_expect_accuracy"):
            n = f" (n={a['answer_expect_n']})" if k == "answer_expect_accuracy" else ""
            lines.append(f"| {k} | {a[k]}{n} |")
        lines.append(f"| gold-evidence upper bound (expect accuracy) | {a['gold_evidence_upper_bound']['answer_expect_accuracy']} |")
        lines.append(f"| end-to-end latency p50 / p95 ms | {a['latency_ms']['p50']} / {a['latency_ms']['p95']} |")
        lines.append(f"| generation latency p50 / p95 ms | {a['generation_ms']['p50']} / {a['generation_ms']['p95']} |")
        lines += ["", "Status accuracy by category:", "", "| Category | Status accuracy |", "|---|---|"]
        lines += [f"| {c} | {v} |" for c, v in a["by_category"].items()]
        fails = [r for r in a["rows"] if not r["status_ok"]]
        if fails:
            lines += ["", "### Answer-level failures", "", "| id | category | expected | got | confidence |", "|---|---|---|---|---|"]
            lines += [f"| {r['id']} | {r['category']} | {r['expected']} | {r['status']} | {r['confidence']} |" for r in fails]
    idx = report["index"]
    lines += ["", "## Index cost", "", f"- Build timings (s): {idx['timings_s']}",
              f"- BM25: {idx['bm25']}",
              f"- Files (bytes): {idx['size_bytes']}", "",
              "![metrics](metrics_by_method.png)", "", "![categories](ndcg_by_category.png)", "", "![latency](latency.png)", ""]
    (out / "benchmark.md").write_text("\n".join(lines))
    print(f"  wrote {out / 'benchmark.md'}")
