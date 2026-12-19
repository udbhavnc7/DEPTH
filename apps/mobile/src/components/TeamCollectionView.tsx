import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Shield,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { SavedDecision } from "../lib/deviceStore";
import {
  TeamAccessDeniedError,
  type TeamAuditRecord,
  type TeamFindingRecord,
  type TeamMemberRecord,
  type TeamRole,
  type TeamSpaceClient,
} from "../lib/r3Governance";

interface TeamCollectionViewProps {
  decisions: SavedDecision[];
  teamClient: TeamSpaceClient;
}

export function TeamCollectionView({ decisions, teamClient }: TeamCollectionViewProps) {
  const space = teamClient.getDefaultSpace();
  const [callerId, setCallerId] = useState("lead-owner");
  const [members, setMembers] = useState<TeamMemberRecord[]>([]);
  const [findings, setFindings] = useState<TeamFindingRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<TeamAuditRecord[]>([]);
  const [newMemberId, setNewMemberId] = useState("");
  const [newRole, setNewRole] = useState<TeamRole>("viewer");
  const [selectedDecisionId, setSelectedDecisionId] = useState(decisions[0]?.id ?? "");
  const [consentAccepted, setConsentAccepted] = useState(true);
  const [lookupRecordId, setLookupRecordId] = useState("");
  const [fetchedRecord, setFetchedRecord] = useState<TeamFindingRecord | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const reloadSpace = useCallback(
    async (actor = callerId) => {
      setStatusError(null);
      try {
        const [memList, findList] = await Promise.all([
          teamClient.listMembers(space.tenant_id, actor, space.space_id),
          teamClient.listFindings(space.tenant_id, actor, space.space_id),
        ]);
        setMembers(memList);
        setFindings(findList);
        try {
          const logs = await teamClient.listAudit(space.tenant_id, actor, space.space_id);
          setAuditLogs(logs);
        } catch {
          setAuditLogs([]);
        }
      } catch (err) {
        setMembers([]);
        setFindings([]);
        setAuditLogs([]);
        setStatusError(
          err instanceof Error ? err.message : "Access denied for team workspace."
        );
      }
    },
    [callerId, space.space_id, space.tenant_id, teamClient]
  );

  useEffect(() => {
    void reloadSpace(callerId);
  }, [callerId, reloadSpace]);

  useEffect(() => {
    if (!selectedDecisionId && decisions[0]) {
      setSelectedDecisionId(decisions[0].id);
    }
  }, [decisions, selectedDecisionId]);

  const handleAddMember = async () => {
    const clean = newMemberId.trim();
    if (!clean) return;
    setStatusError(null);
    setStatusNotice(null);
    try {
      await teamClient.addMember(space.tenant_id, callerId, space.space_id, clean, newRole);
      setNewMemberId("");
      setStatusNotice(`Added ${clean} (${newRole}).`);
      await reloadSpace();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : "Could not add member.");
    }
  };

  const handleRemoveMember = async (memberId: string) => {
    setStatusError(null);
    setStatusNotice(null);
    try {
      await teamClient.removeMember(space.tenant_id, callerId, space.space_id, memberId);
      setStatusNotice(`Revoked ${memberId}; access terminated immediately.`);
      await reloadSpace();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : "Could not revoke member.");
    }
  };

  const handlePublishSelected = async () => {
    const dec = decisions.find((d) => d.id === selectedDecisionId);
    const cap = dec?.captures[0];
    const ev = cap?.evidence[0];
    if (!dec || !cap || !ev) return;

    setStatusError(null);
    setStatusNotice(null);
    try {
      if (consentAccepted) {
        await teamClient.recordConsent(space.tenant_id, callerId, space.space_id, "r3-public-v1");
      }
      const recordId = `rec-${dec.id}`;
      // Structurally exclude dec.note and dec.project_id from published finding (F40).
      const created = await teamClient.publishPublicFinding(
        space.tenant_id,
        callerId,
        {
          record_id: recordId,
          space_id: space.space_id,
          title: dec.title,
          major: cap.major,
          snapshot: cap.snapshot,
          finding_label: cap.finding,
          excerpt: ev.excerpt,
          source_url: ev.source_url,
          captured_at: cap.captured_at,
        }
      );
      setLookupRecordId(created.record_id);
      setStatusNotice(`Published public record ${created.record_id} (private notes excluded).`);
      await reloadSpace();
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : "Publish failed.");
    }
  };

  const handleFetchByRecordId = async () => {
    const target = lookupRecordId.trim();
    if (!target) return;
    setStatusError(null);
    setFetchedRecord(null);
    try {
      const rec = await teamClient.getFinding(
        space.tenant_id,
        callerId,
        space.space_id,
        target
      );
      setFetchedRecord(rec);
    } catch (err) {
      setFetchedRecord(null);
      if (err instanceof TeamAccessDeniedError) {
        setStatusError(err.message);
      } else {
        setStatusError(err instanceof Error ? err.message : "Retrieval failed.");
      }
      // Refresh audit log if owner switches back later
      if (callerId === "lead-owner") {
        void reloadSpace("lead-owner");
      }
    }
  };

  return (
    <section aria-label="Team collection workspace" className="space-y-4">
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[var(--depth-source)]" aria-hidden="true" />
            <div>
              <h2 className="text-lg font-semibold text-[var(--depth-ink)]">{space.name}</h2>
              <p className="text-xs text-[var(--depth-secondary)]">
                Isolated tenant service (separate from anonymous R1 API) · Public excerpts only
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <label
              htmlFor="team-caller-select"
              className="text-xs font-medium text-[var(--depth-secondary)]"
            >
              Acting as
            </label>
            <select
              id="team-caller-select"
              aria-label="Acting team member"
              value={callerId}
              onChange={(e) => {
                setCallerId(e.target.value);
                setFetchedRecord(null);
              }}
              className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              <option value="lead-owner">lead-owner (owner)</option>
              <option value="teammate-viewer">teammate-viewer (viewer)</option>
              {members
                .filter(
                  (m) => m.member_id !== "lead-owner" && m.member_id !== "teammate-viewer"
                )
                .map((m) => (
                  <option key={m.member_id} value={m.member_id}>
                    {m.member_id} ({m.role} · {m.status})
                  </option>
                ))}
            </select>
          </div>
        </div>

        {statusError && (
          <div
            role="alert"
            data-testid="team-error-banner"
            className="flex items-start gap-2 rounded-xl border border-[var(--depth-review)]/60 bg-[var(--depth-canvas)] p-3 text-sm text-[var(--depth-review)]"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusError}</span>
          </div>
        )}

        {statusNotice && (
          <div className="flex items-start gap-2 rounded-xl border border-[var(--depth-supported)]/50 bg-[var(--depth-canvas)] p-3 text-sm text-[var(--depth-supported)]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{statusNotice}</span>
          </div>
        )}
      </div>

      {/* Membership & Revocation */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <div className="flex items-center gap-2">
          <Shield className="h-4 w-4 text-[var(--depth-supported)]" aria-hidden="true" />
          <h3 className="text-base font-semibold text-[var(--depth-ink)]">
            Members &amp; immediate revocation
          </h3>
        </div>

        <ul className="space-y-2">
          {members.map((m) => (
            <li
              key={m.member_id}
              data-testid={`team-member-${m.member_id}`}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3.5 py-2.5"
            >
              <div>
                <p className="text-sm font-semibold text-[var(--depth-ink)]">{m.member_id}</p>
                <p className="text-xs text-[var(--depth-secondary)]">
                  Role: {m.role} · Status: {m.status}
                </p>
              </div>
              {m.role !== "owner" && m.status === "active" && callerId === "lead-owner" && (
                <button
                  type="button"
                  aria-label={`Remove member ${m.member_id}`}
                  onClick={() => void handleRemoveMember(m.member_id)}
                  className="inline-flex min-h-12 items-center gap-1.5 rounded-xl border border-[var(--depth-review)]/50 px-3 text-xs font-semibold text-[var(--depth-review)]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Remove</span>
                </button>
              )}
            </li>
          ))}
        </ul>

        {callerId === "lead-owner" && (
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={newMemberId}
              onChange={(e) => setNewMemberId(e.target.value)}
              placeholder="Member ID (e.g. sre-alex)"
              aria-label="New member ID"
              className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            />
            <select
              aria-label="New member role"
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as TeamRole)}
              className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
            <button
              type="button"
              onClick={() => void handleAddMember()}
              className="inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
            >
              <UserPlus className="h-4 w-4" aria-hidden="true" />
              <span>Add member</span>
            </button>
          </div>
        )}
      </div>

      {/* Publish public-only finding */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h3 className="text-base font-semibold text-[var(--depth-ink)]">
          Publish public finding (notes stripped)
        </h3>
        {decisions.length === 0 ? (
          <p className="text-xs text-[var(--depth-secondary)]">
            Save a decision first to share its public documentation capture with the team.
          </p>
        ) : (
          <div className="space-y-2.5">
            <select
              aria-label="Decision to share publicly"
              value={selectedDecisionId}
              onChange={(e) => setSelectedDecisionId(e.target.value)}
              className="min-h-12 w-full rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-sm text-[var(--depth-ink)]"
            >
              {decisions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.title} (PostgreSQL {d.captures[0]?.major ?? "16"})
                </option>
              ))}
            </select>

            <label className="flex min-h-12 items-center gap-2.5 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 text-xs text-[var(--depth-ink)]">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="h-4 w-4"
              />
              <span>
                Confirm public documentation share policy (private notes &amp; project labels excluded)
              </span>
            </label>

            <button
              type="button"
              onClick={() => void handlePublishSelected()}
              className="min-h-12 rounded-xl bg-[var(--depth-action-fill)] px-4 text-sm font-semibold text-[var(--depth-action-ink)]"
            >
              Publish finding to space
            </button>
          </div>
        )}
      </div>

      {/* Direct retrieval by record ID (AT-F40 test path) */}
      <div className="space-y-3 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-surface)] p-4">
        <h3 className="text-base font-semibold text-[var(--depth-ink)]">
          Retrieve shared record by ID
        </h3>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={lookupRecordId}
            onChange={(e) => setLookupRecordId(e.target.value)}
            placeholder="Known record ID (e.g. rec-...)"
            aria-label="Team record ID lookup"
            className="min-h-12 flex-1 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 font-mono text-sm text-[var(--depth-ink)]"
          />
          <button
            type="button"
            onClick={() => void handleFetchByRecordId()}
            className="min-h-12 rounded-xl border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-4 text-sm font-semibold text-[var(--depth-action)]"
          >
            Retrieve record
          </button>
        </div>

        {fetchedRecord && (
          <div
            data-testid="team-fetched-record"
            className="rounded-xl border border-[var(--depth-supported)]/50 bg-[var(--depth-canvas)] p-3.5"
          >
            <p className="font-semibold text-[var(--depth-ink)]">
              {fetchedRecord.title} · PostgreSQL {fetchedRecord.major} ({fetchedRecord.snapshot})
            </p>
            <p className="mt-1 text-sm text-[var(--depth-secondary)]">{fetchedRecord.excerpt}</p>
            <p className="mt-1 inline-flex items-center gap-1 text-xs text-[var(--depth-action)]">
              <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{fetchedRecord.source_url}</span>
            </p>
          </div>
        )}

        {findings.length > 0 && (
          <div className="space-y-1.5 pt-1">
            <p className="text-xs font-medium text-[var(--depth-secondary)]">
              Published public records ({findings.length})
            </p>
            <ul className="space-y-1.5">
              {findings.map((f) => (
                <li
                  key={f.record_id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--depth-line)] bg-[var(--depth-canvas)] px-3 py-2 text-xs"
                >
                  <button
                    type="button"
                    onClick={() => setLookupRecordId(f.record_id)}
                    className="font-mono text-[var(--depth-action)]"
                  >
                    {f.record_id}
                  </button>
                  <span className="text-[var(--depth-secondary)]">
                    PG {f.major} · {f.finding_label}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {auditLogs.length > 0 && (
          <div className="space-y-1.5 pt-2">
            <p className="text-xs font-medium text-[var(--depth-secondary)]">
              Audit trail ({auditLogs.length})
            </p>
            <ul className="space-y-1 text-[0.75rem] font-mono text-[var(--depth-secondary)]">
              {auditLogs.slice(0, 6).map((a) => (
                <li key={a.seq} className="flex items-center gap-1.5">
                  <AlertCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {a.actor_id} {a.action} {a.target_id} [{a.outcome}]
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
