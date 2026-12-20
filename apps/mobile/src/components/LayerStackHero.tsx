import { Database, HardDrive, ShieldCheck, Sparkles } from "lucide-react";
import { useState } from "react";
import type { Major } from "../lib/protocol";

interface LayerSpec {
  id: string;
  level: string;
  name: string;
  engine: string;
  detail: string;
  invariant: string;
  color: "source" | "action" | "supported" | "review";
  Icon: typeof Database;
}

const LAYERS: LayerSpec[] = [
  {
    id: "store",
    level: "L4",
    name: "Local Evidence Ledger",
    engine: "SQLite v4 · Ed25519 packs",
    detail: "Decisions, upgrade queues, investigations, recall cards, and signed offline chapters persist exclusively on-device.",
    invariant: "Zero cloud note sync · 50 MB hard cap",
    color: "supported",
    Icon: HardDrive,
  },
  {
    id: "verify",
    level: "L3",
    name: "Citation & Scope Gate",
    engine: "Rust protocol validator",
    detail: "Revalidates chunk IDs, UTF-8 byte ranges, SHA-256 digests, and release URLs after every ranking or generation pass.",
    invariant: "Wrong-release hits blocked (0 allowed)",
    color: "source",
    Icon: ShieldCheck,
  },
  {
    id: "retrieve",
    level: "L2",
    name: "Hybrid Retrieval Engine",
    engine: "Lua 5.4 BM25 · BGE-small · RRF k=60",
    detail: "Sandboxed pure-Lua BM25 runs alongside exact float32 cosine scan over contextual vectors, fused deterministically.",
    invariant: "Out-of-domain queries abstain (Insufficient)",
    color: "action",
    Icon: Sparkles,
  },
  {
    id: "corpus",
    level: "L1",
    name: "Immutable Snapshot Handles",
    engine: "PostgreSQL 16 & 17 manifests",
    detail: "Separate read-only indexes per major release with legal notices, SQLSTATE Appendix A lookup, and predicate facts.",
    invariant: "Pinned scope handle owned per query",
    color: "review",
    Icon: Database,
  },
];

interface LayerStackHeroProps {
  effectiveMajor: Major | null;
  snapshotId: string | null;
  decisionCount: number;
  installedPacksCount: number;
  isFixture: boolean;
}

function strokeFor(color: LayerSpec["color"]): string {
  if (color === "source") return "var(--depth-source)";
  if (color === "action") return "var(--depth-action)";
  if (color === "supported") return "var(--depth-supported)";
  return "var(--depth-review)";
}

/**
 * Interactive isometric architecture hero portraying DEPTH as a systems verification layer.
 */
export function LayerStackHero({
  effectiveMajor,
  snapshotId,
  decisionCount,
  installedPacksCount,
  isFixture,
}: LayerStackHeroProps) {
  const [selectedId, setSelectedId] = useState<string>("verify");
  const active = LAYERS.find((l) => l.id === selectedId) ?? LAYERS[1]!;

  return (
    <section
      aria-label="DEPTH architecture layer overview"
      className="depth-card depth-card-accent overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--depth-line)] bg-[var(--depth-pane-header)] px-4 py-2.5">
        <div className="flex items-center gap-2 font-mono text-[0.7rem] font-semibold tracking-wider text-[var(--depth-secondary)] uppercase">
          <span className="h-2 w-2 rounded-full bg-[var(--depth-supported)]" aria-hidden="true" />
          <span>DEPTH Verification Layer</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[0.68rem] text-[var(--depth-muted)]">
          <span>{effectiveMajor ? `scope: pg${effectiveMajor}` : "scope: unselected"}</span>
          {snapshotId && <span className="hidden sm:inline">{snapshotId}</span>}
          <span>{isFixture ? "mode: fixture" : "mode: live"}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 p-4 lg:grid-cols-[1.08fr_1fr] lg:items-center lg:p-5">
        {/* Left: Interactive Isometric Layer Stack SVG */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--depth-line)] bg-[var(--depth-excerpt-bg)] p-4">
          <svg
            viewBox="0 0 320 218"
            className="h-auto w-full max-w-[300px]"
            role="img"
            aria-label="Four-layer isometric diagram: L1 Snapshots, L2 Hybrid Retrieval, L3 Citation Gate, L4 Local Ledger"
          >
            {LAYERS.slice()
              .reverse()
              .map((layer, revIdx) => {
                // Draw bottom (L1) to top (L4)
                const yOffset = 152 - revIdx * 36;
                const isSelected = layer.id === selectedId;
                const color = strokeFor(layer.color);
                return (
                  <g
                    key={layer.id}
                    onClick={() => setSelectedId(layer.id)}
                    onMouseEnter={() => setSelectedId(layer.id)}
                    style={{ cursor: "pointer" }}
                  >
                    <path
                      d={`M160 ${yOffset - 28} L268 ${yOffset} L160 ${yOffset + 28} L52 ${yOffset} Z`}
                      fill={color}
                      fillOpacity={isSelected ? "0.24" : "0.07"}
                      stroke={color}
                      strokeWidth={isSelected ? "2" : "1"}
                      strokeOpacity={isSelected ? "0.95" : "0.42"}
                    />
                    <path
                      d={`M52 ${yOffset} L160 ${yOffset + 28} L160 ${yOffset + 38} L52 ${yOffset + 10} Z`}
                      fill={color}
                      fillOpacity={isSelected ? "0.18" : "0.05"}
                    />
                    <path
                      d={`M268 ${yOffset} L160 ${yOffset + 28} L160 ${yOffset + 38} L268 ${yOffset + 10} Z`}
                      fill={color}
                      fillOpacity={isSelected ? "0.11" : "0.03"}
                    />
                    <text
                      x="160"
                      y={yOffset + 4}
                      textAnchor="middle"
                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                      fontSize="10"
                      fontWeight={isSelected ? "700" : "500"}
                      fill={isSelected ? "var(--depth-ink)" : "var(--depth-secondary)"}
                    >
                      {layer.level} · {layer.name}
                    </text>
                  </g>
                );
              })}
          </svg>
          <p className="mt-2 font-mono text-[0.68rem] text-[var(--depth-muted)]">
            Hover or click any layer to inspect its contract
          </p>
        </div>

        {/* Right: Active Layer Contract + Selectable Rows */}
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="rounded-md border px-2 py-0.5 font-mono text-[0.7rem] font-bold"
                style={{
                  borderColor: strokeFor(active.color),
                  color: strokeFor(active.color),
                }}
              >
                {active.level}
              </span>
              <h2 className="text-[1.0625rem] font-semibold tracking-tight text-[var(--depth-ink)]">
                {active.name}
              </h2>
            </div>
            <p className="font-mono text-[0.72rem] text-[var(--depth-source)]">
              {active.engine}
            </p>
            <p className="text-[0.875rem] leading-[1.4rem] text-[var(--depth-secondary)]">
              {active.detail}
            </p>
            <p className="inline-flex items-center gap-1.5 pt-0.5 font-mono text-[0.72rem] text-[var(--depth-supported)]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{active.invariant}</span>
            </p>
          </div>

          <div className="grid grid-cols-1 gap-1.5 border-t border-[var(--depth-line)] pt-3">
            {LAYERS.map((layer) => {
              const selected = layer.id === selectedId;
              const Icon = layer.Icon;
              return (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => setSelectedId(layer.id)}
                  className={`depth-layer-row flex items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left ${
                    selected
                      ? "border-[var(--depth-line-strong)] bg-[var(--depth-surface-elevated)]"
                      : "border-transparent hover:border-[var(--depth-line)] hover:bg-[var(--depth-excerpt-bg)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: strokeFor(layer.color) }}
                      aria-hidden="true"
                    />
                    <span className="truncate font-mono text-[0.72rem] font-semibold text-[var(--depth-ink)]">
                      {layer.level} {layer.name}
                    </span>
                  </span>
                  <span className="shrink-0 font-mono text-[0.68rem] text-[var(--depth-muted)]">
                    {layer.id === "store"
                      ? `${decisionCount} saved · ${installedPacksCount} packs`
                      : layer.id === "corpus"
                      ? "PG 16 / 17"
                      : layer.id === "retrieve"
                      ? "rrf-v1"
                      : "sha256"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
