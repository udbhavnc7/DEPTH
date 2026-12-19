import { AlertCircle, CheckCircle2, Eye, Plus, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import type {
  DeviceStoreClient,
  RecallCardRecord,
  SavedDecision,
} from "../lib/deviceStore";
import type { Catalog, Major } from "../lib/protocol";

interface RecallViewProps {
  cards: RecallCardRecord[];
  decisions: SavedDecision[];
  catalog: Catalog | null;
  deviceStore: DeviceStoreClient;
  onRefresh: () => Promise<void>;
}

export function RecallView({
  cards,
  decisions,
  catalog,
  deviceStore,
  onRefresh,
}: RecallViewProps) {
  const [selectedDecisionId, setSelectedDecisionId] = useState("");
  const [revealedIds, setRevealedIds] = useState<Set<string>>(new Set());

  const readySnapshots = useMemo(() => {
    const map = new Map<Major, string>();
    for (const entry of catalog?.entries ?? []) {
      if (entry.state === "ready" && !map.has(entry.scope.major)) {
        map.set(entry.scope.major, entry.scope.snapshot);
      }
    }
    return map;
  }, [catalog]);

  const effectiveDecisionId = selectedDecisionId || decisions[0]?.id || "";

  const handleCreateCard = async () => {
    const dec = decisions.find((d) => d.id === effectiveDecisionId);
    if (!dec) return;
    const cap = dec.captures[0]!;
    const ev = cap.evidence[0]!;
    await deviceStore.createRecallCard({
      id: `card-${Date.now()}`,
      decision_id: dec.id,
      prompt: dec.question,
      answer_summary: `${cap.finding} — ${ev.excerpt.slice(0, 220)}`,
      major: cap.major,
      snapshot: cap.snapshot,
      source_url: ev.source_url,
      due_at: null,
      created_at: new Date().toISOString(),
    });
    await onRefresh();
  };

  const toggleReveal = (id: string) => {
    setRevealedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <section aria-label="Recall cards" className="space-y-4">
      <div className="space-y-2.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h2 className="text-lg font-semibold text-[var(--depth-ink)]">Recall cards</h2>
        <p className="text-xs text-[var(--depth-secondary)]">
          Practice documented PostgreSQL facts from your saved evidence. Cards check snapshot freshness locally with zero reminders or streaks.
        </p>

        {decisions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Choose saved decision for recall card"
              value={effectiveDecisionId}
              onChange={(e) => setSelectedDecisionId(e.target.value)}
              className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleCreateCard()}
              className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Add recall card</span>
            </button>
          </div>
        )}
      </div>

      {cards.length === 0 ? (
        <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 text-[0.9375rem] text-[var(--depth-secondary)]">
          No recall cards yet. Create one from a saved decision above.
        </div>
      ) : (
        <ul className="space-y-3">
          {cards.map((card) => {
            const revealed = revealedIds.has(card.id);
            const latest = readySnapshots.get(card.major);
            const isOlder = latest !== undefined && latest !== card.snapshot;

            return (
              <li
                key={card.id}
                data-testid={`recall-card-${card.id}`}
                className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs text-[var(--depth-source)]">
                    PostgreSQL {card.major} · {card.snapshot}
                  </span>
                  {isOlder && (
                    <span
                      data-testid={`recall-older-badge-${card.id}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--depth-review)]/50 bg-[var(--depth-review)]/15 px-2 py-0.5 text-xs font-semibold text-[var(--depth-review)]"
                    >
                      <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Newer snapshot available ({latest})</span>
                    </span>
                  )}
                </div>

                <h3 className="text-base font-semibold text-[var(--depth-ink)]">{card.prompt}</h3>

                {revealed && (
                  <div className="space-y-2 rounded-xl border border-[var(--depth-source)]/50 bg-[var(--depth-canvas)] p-3">
                    <p className="text-sm text-[var(--depth-ink)]">{card.answer_summary}</p>
                    <p className="break-all font-mono text-xs text-[var(--depth-source)]">
                      Source ({card.snapshot}): {card.source_url}
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleReveal(card.id)}
                    className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-semibold text-[var(--depth-action)]"
                  >
                    <Eye className="h-4 w-4" aria-hidden="true" />
                    <span>{revealed ? "Hide answer" : "Reveal answer"}</span>
                  </button>

                  {revealed && (
                    <button
                      type="button"
                      onClick={() =>
                        void deviceStore
                          .markRecallCardReviewed(card.id, new Date().toISOString())
                          .then(onRefresh)
                      }
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-supported)] px-4 text-sm font-semibold text-[var(--depth-supported)]"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>{card.last_reviewed_at ? "Reviewed" : "Mark reviewed"}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    aria-label={`Delete recall card ${card.prompt}`}
                    onClick={() => void deviceStore.deleteRecallCard(card.id).then(onRefresh)}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] px-3 text-xs text-red-300"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
