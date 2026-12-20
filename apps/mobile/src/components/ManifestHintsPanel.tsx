import { AlertTriangle, CheckCircle2, FileCode2, ShieldCheck } from "lucide-react";
import { useState } from "react";
import {
  parseManifestHints,
  type ManifestHintResult,
  type ManifestSuggestion,
} from "../lib/r3Governance";

interface ManifestHintsPanelProps {
  onApplySuggestion: (suggestion: ManifestSuggestion) => Promise<void> | void;
}

export function ManifestHintsPanel({ onApplySuggestion }: ManifestHintsPanelProps) {
  const [filename, setFilename] = useState("docker-compose.yml");
  const [manifestContent, setManifestContent] = useState("");
  const [result, setResult] = useState<ManifestHintResult | null>(null);
  const [appliedLabel, setAppliedLabel] = useState<string | null>(null);

  const handleAnalyzeLocal = async () => {
    setAppliedLabel(null);
    const hints = await parseManifestHints(filename, manifestContent);
    setResult(hints);
  };

  const handleConfirmSuggestion = async (s: ManifestSuggestion) => {
    await onApplySuggestion(s);
    setAppliedLabel(`${s.product} ${s.version}`);
  };

  return (
    <div className="depth-card min-w-0 space-y-3 overflow-hidden p-4">
      <div className="flex items-start gap-2.5">
        <FileCode2 className="mt-0.5 h-5 w-5 shrink-0 text-[var(--depth-source)]" aria-hidden="true" />
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-[var(--depth-ink)]">
            Local manifest hints
          </h2>
          <p className="text-xs text-[var(--depth-secondary)]">
            Parsed strictly on-device. File contents never leave this device and suggestions always require your confirmation.
          </p>
        </div>
      </div>

      <div className="min-w-0 space-y-2">
        <div className="flex min-w-0 flex-col gap-2">
          <input
            type="text"
            aria-label="Manifest file name"
            value={filename}
            onChange={(e) => setFilename(e.target.value)}
            placeholder="docker-compose.yml, .tool-versions, Cargo.toml..."
            className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 font-mono text-xs text-[var(--depth-ink)]"
          />
          <input
            type="file"
            aria-label="Open local manifest file"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setFilename(file.name);
              void file.text().then((txt) => {
                setManifestContent(txt);
                void parseManifestHints(file.name, txt).then((res) => {
                  setResult(res);
                  setAppliedLabel(null);
                });
              });
            }}
            className="min-h-12 w-full min-w-0 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 py-2 text-xs text-[var(--depth-secondary)] file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--depth-surface-elevated)] file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[var(--depth-ink)]"
          />
        </div>

        <textarea
          rows={3}
          aria-label="Manifest contents (stays on-device)"
          value={manifestContent}
          onChange={(e) => setManifestContent(e.target.value)}
          placeholder="Paste docker-compose.yml, .tool-versions, or pyproject.toml snippet..."
          className="w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3 font-mono text-xs text-[var(--depth-ink)]"
        />

        <button
          type="button"
          onClick={() => void handleAnalyzeLocal()}
          className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-4 text-sm font-semibold text-[var(--depth-action)]"
        >
          Scan manifest locally
        </button>
      </div>

      {result && (
        <div
          data-testid="manifest-hints-result"
          className="space-y-2.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--depth-supported)]">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Parsed on-device from {result.filename}</span>
            </span>
            {result.ambiguous && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--depth-review)]">
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Ambiguous constraints · Confirmation required</span>
              </span>
            )}
          </div>

          {result.suggestions.length === 0 ? (
            <p className="text-xs text-[var(--depth-secondary)]">
              No supported engine version hints matched.
            </p>
          ) : (
            <ul className="space-y-2">
              {result.suggestions.map((s) => (
                <li
                  key={`${s.product}:${s.version}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-surface)] px-3 py-2"
                >
                  <div>
                    <p className="text-sm font-semibold text-[var(--depth-ink)]">
                      {s.product} {s.version}{" "}
                      <span className="font-mono text-xs text-[var(--depth-secondary)]">
                        ({s.confidence})
                      </span>
                    </p>
                    <p className="text-xs text-[var(--depth-secondary)]">{s.reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleConfirmSuggestion(s)}
                    className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-3.5 text-xs font-semibold text-[var(--depth-action-ink)]"
                  >
                    Confirm {s.product} {s.version}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {result.unsupported_mentions.length > 0 && (
            <p className="text-xs text-[var(--depth-review)]">
              Unsupported releases detected locally (not selectable):{" "}
              {result.unsupported_mentions.join(", ")}
            </p>
          )}

          {appliedLabel && (
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--depth-supported)]">
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Confirmed local profile version: {appliedLabel}</span>
            </p>
          )}
        </div>
      )}
    </div>
  );
}
