import type { Major } from "../lib/protocol";

export type ConflictCheck =
  | { kind: "none" }
  | { kind: "missing_scope" }
  | { kind: "both_versions"; majors: [Major, Major] }
  | { kind: "conflict"; activeMajor: Major; mentionedMajor: Major };

/**
 * Inspects question text locally before transmission to catch release mismatches (F03).
 * Never sends telemetry or modifies the saved profile.
 */
export function detectScopeConflict(
  question: string,
  activeMajor: Major | null
): ConflictCheck {
  if (!activeMajor) {
    return { kind: "missing_scope" };
  }

  const mentions16 = /\b(?:pg|postgres|postgresql|version|release|v)?\s*16(?:\.\d+)?\b/i.test(
    question
  );
  const mentions17 = /\b(?:pg|postgres|postgresql|version|release|v)?\s*17(?:\.\d+)?\b/i.test(
    question
  );

  if (mentions16 && mentions17) {
    return { kind: "both_versions", majors: ["16", "17"] };
  }
  if (activeMajor === "16" && mentions17) {
    return { kind: "conflict", activeMajor: "16", mentionedMajor: "17" };
  }
  if (activeMajor === "17" && mentions16) {
    return { kind: "conflict", activeMajor: "17", mentionedMajor: "16" };
  }
  return { kind: "none" };
}

/**
 * Generates an ephemeral, non-logged local fingerprint for request-tuple matching.
 */
export function makeQuestionFingerprint(text: string): string {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}
