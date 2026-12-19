import { ArrowDown, ArrowUp, FolderPlus, MessageSquarePlus, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import type {
  DeviceStoreClient,
  InvestigationItemRecord,
  InvestigationRecord,
  SavedDecision,
} from "../lib/deviceStore";
import type { Major } from "../lib/protocol";

interface InvestigationsViewProps {
  investigations: InvestigationRecord[];
  decisions: SavedDecision[];
  deviceStore: DeviceStoreClient;
  onRefresh: () => Promise<void>;
  onConfirmFollowUp: (major: Major, questionText: string) => void;
}

export function InvestigationsView({
  investigations,
  decisions,
  deviceStore,
  onRefresh,
  onConfirmFollowUp,
}: InvestigationsViewProps) {
  const [newTitle, setNewTitle] = useState("");
  const [attachDecisionByInv, setAttachDecisionByInv] = useState<Record<string, string>>({});
  const [followUpDraft, setFollowUpDraft] = useState<{
    item: InvestigationItemRecord;
    question: string;
    major: Major;
  } | null>(null);

  const handleCreate = async () => {
    const clean = newTitle.trim();
    if (!clean) return;
    await deviceStore.createInvestigation(`inv-${Date.now()}`, clean, new Date().toISOString());
    setNewTitle("");
    await onRefresh();
  };

  const handleAttach = async (inv: InvestigationRecord) => {
    const candidateId =
      attachDecisionByInv[inv.id] ??
      decisions.find((d) => !inv.items.some((i) => i.decision_id === d.id))?.id;
    if (!candidateId) return;
    await deviceStore.attachDecisionToInvestigation(
      inv.id,
      candidateId,
      new Date().toISOString()
    );
    await onRefresh();
  };

  const handleMove = async (inv: InvestigationRecord, idx: number, delta: -1 | 1) => {
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= inv.items.length) return;
    const ids = inv.items.map((i) => i.decision_id);
    const tmp = ids[idx]!;
    ids[idx] = ids[targetIdx]!;
    ids[targetIdx] = tmp;
    await deviceStore.reorderInvestigationItems(inv.id, ids, new Date().toISOString());
    await onRefresh();
  };

  const handleDelete = async (invId: string) => {
    await deviceStore.deleteInvestigation(invId);
    await onRefresh();
  };

  return (
    <section aria-label="Investigation threads" className="space-y-4">
      <div className="space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h2 className="text-lg font-semibold text-[var(--depth-ink)]">Investigations</h2>
        <p className="text-xs text-[var(--depth-secondary)]">
          Group saved findings into ordered threads on device. Follow-up previews send only the confirmed question.
        </p>
        <div className="flex gap-2">
          <input
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New investigation title..."
            maxLength={120}
            aria-label="New investigation title"
            className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
          />
          <button
            type="button"
            onClick={() => void handleCreate()}
            className="inline-flex min-h-12 items-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
          >
            <FolderPlus className="h-4 w-4" aria-hidden="true" />
            <span>Create</span>
          </button>
        </div>
      </div>

      {followUpDraft && (
        <div
          role="region"
          aria-label="Standalone follow-up preview"
          className="space-y-3 rounded-xl border border-[var(--depth-action)] bg-[var(--depth-surface)] p-4"
        >
          <h3 className="text-base font-semibold text-[var(--depth-ink)]">
            Standalone follow-up preview
          </h3>
          <p className="text-xs text-[var(--depth-secondary)]">
            Only this confirmed question and selected PostgreSQL release leave the device. Notes and thread history stay local.
          </p>
          <textarea
            rows={2}
            value={followUpDraft.question}
            onChange={(e) =>
              setFollowUpDraft((prev) => (prev ? { ...prev, question: e.target.value } : null))
            }
            aria-label="Follow-up question text"
            className="w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3 text-sm text-[var(--depth-ink)]"
          />
          <div className="flex flex-wrap gap-2">
            {(["16", "17"] as const).map((m) => (
              <button
                key={m}
                type="button"
                aria-pressed={followUpDraft.major === m}
                onClick={() =>
                  setFollowUpDraft((prev) => (prev ? { ...prev, major: m } : null))
                }
                className={`min-h-12 rounded-xl border px-3.5 text-sm font-semibold ${
                  followUpDraft.major === m
                    ? "border-[var(--depth-action-fill)] bg-[var(--depth-action-fill)] text-[var(--depth-action-ink)]"
                    : "border-[var(--depth-line)] text-[var(--depth-ink)]"
                }`}
              >
                PostgreSQL {m}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={followUpDraft.question.trim().length === 0}
              onClick={() => {
                const { major, question } = followUpDraft;
                setFollowUpDraft(null);
                onConfirmFollowUp(major, question.trim());
              }}
              className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)] disabled:opacity-50"
            >
              Confirm &amp; search
            </button>
            <button
              type="button"
              onClick={() => setFollowUpDraft(null)}
              className="min-h-12 rounded-xl border border-[var(--depth-line)] px-4 text-sm font-medium text-[var(--depth-secondary)]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {investigations.length === 0 ? (
        <div className="rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-5 text-[0.9375rem] text-[var(--depth-secondary)]">
          No investigation threads yet. Create one above to organize saved findings in sequence.
        </div>
      ) : (
        <ul className="space-y-4">
          {investigations.map((inv) => {
            const unattached = decisions.filter(
              (d) => !inv.items.some((it) => it.decision_id === d.id)
            );
            const pickedAttach = attachDecisionByInv[inv.id] ?? unattached[0]?.id ?? "";

            return (
              <li
                key={inv.id}
                data-testid={`investigation-${inv.id}`}
                className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-lg font-semibold text-[var(--depth-ink)]">{inv.title}</h3>
                    <p className="text-xs text-[var(--depth-secondary)]">
                      {inv.items.length} ordered {inv.items.length === 1 ? "step" : "steps"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete investigation ${inv.title}`}
                    onClick={() => void handleDelete(inv.id)}
                    className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] px-3 text-xs font-medium text-red-300"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>

                {unattached.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    <select
                      aria-label={`Choose decision to attach to ${inv.title}`}
                      value={pickedAttach}
                      onChange={(e) =>
                        setAttachDecisionByInv((prev) => ({
                          ...prev,
                          [inv.id]: e.target.value,
                        }))
                      }
                      className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
                    >
                      {unattached.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleAttach(inv)}
                      className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-semibold text-[var(--depth-action)]"
                    >
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Attach</span>
                    </button>
                  </div>
                )}

                {inv.items.length > 0 && (
                  <ol className="space-y-2.5">
                    {inv.items.map((item, idx) => (
                      <li
                        key={item.decision_id}
                        data-testid={`investigation-item-${item.decision_id}`}
                        className="space-y-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs text-[var(--depth-source)]">
                            #{idx + 1} · PG {item.primary_major} ({item.primary_snapshot})
                          </span>
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              disabled={idx === 0}
                              aria-label={`Move ${item.title} up`}
                              onClick={() => void handleMove(inv, idx, -1)}
                              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)] disabled:opacity-40"
                            >
                              <ArrowUp className="h-4 w-4" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === inv.items.length - 1}
                              aria-label={`Move ${item.title} down`}
                              onClick={() => void handleMove(inv, idx, 1)}
                              className="inline-flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-[var(--depth-line)] text-[var(--depth-ink)] disabled:opacity-40"
                            >
                              <ArrowDown className="h-4 w-4" aria-hidden="true" />
                            </button>
                          </div>
                        </div>

                        <p className="text-sm font-semibold text-[var(--depth-ink)]">{item.title}</p>
                        <p className="text-xs text-[var(--depth-secondary)]">{item.primary_finding}</p>
                        <p className="break-all font-mono text-[0.75rem] text-[var(--depth-source)]">
                          {item.primary_source_url}
                        </p>

                        <button
                          type="button"
                          onClick={() =>
                            setFollowUpDraft({
                              item,
                              question: item.question,
                              major: item.primary_major,
                            })
                          }
                          className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-line)] px-3.5 text-sm font-semibold text-[var(--depth-action)]"
                        >
                          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                          <span>Draft follow-up</span>
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
