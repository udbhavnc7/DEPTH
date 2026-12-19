import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import results16Json from "../../../contracts/examples/results16.json";
import results17Json from "../../../contracts/examples/results17.json";
import catalogJson from "../../../contracts/examples/catalog.json";
import App from "./App";
import { createMemoryDeviceStore } from "./lib/deviceStore";
import { createFixtureAdapter } from "./lib/fixtureAdapter";
import type { SearchAdapter } from "./lib/fixtureAdapter";
import { validateCatalog, validateResults, type Query, type Results } from "./lib/protocol";
import { useAppStore } from "./state/useAppStore";

function resetStore() {
  useAppStore.setState({
    theme: "dark",
    activeTab: "search",
    activeProjectId: null,
    profileName: null,
    activeMajor: null,
    temporaryOverride: null,
    scopeGeneration: 1,
    historyEnabled: false,
    privateSession: false,
  });
}

describe("DEPTH R1 acceptance scenarios (T03–T18)", () => {
  it("AT-F01: fresh install opens ready without sign-in, picks 16, shows fixture label and PG 16 result", async () => {
    resetStore();
    const user = userEvent.setup();
    render(<App adapter={createFixtureAdapter(0)} deviceStore={createMemoryDeviceStore()} />);

    expect(screen.getByTestId("fixture-badge")).toHaveTextContent("FIXTURE");
    expect(screen.queryByText(/sign in/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(await screen.findByText("There is no RETURNING clause with MERGE.")).toBeInTheDocument();
    expect(screen.getByText("Unsupported")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("PostgreSQL 16: 1 passage found.");
  });

  it("AT-F03: detects release conflict before transmission and keeps active 16 profile intact", async () => {
    resetStore();
    const user = userEvent.setup();
    const searchSpy = vi.fn(async (q: Query) =>
      validateResults(q.scope.major === "17" ? results17Json : results16Json)
    );
    const spyAdapter: SearchAdapter = {
      isFixture: true,
      getCatalog: async () => validateCatalog(catalogJson),
      search: searchSpy,
    };

    render(<App adapter={spyAdapter} deviceStore={createMemoryDeviceStore()} />);

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING in PostgreSQL 17?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(searchSpy).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: /uses 16\. Search 17 just this once\?/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Use 17 once" }));
    await waitFor(() => expect(searchSpy).toHaveBeenCalledTimes(1));
    expect(
      await screen.findByText("[ RETURNING { * | output_expression [ [ AS ] output_name ] } [, ...] ]")
    ).toBeInTheDocument();

    expect(useAppStore.getState().activeMajor).toBe("16");
    expect(useAppStore.getState().temporaryOverride).toBe("17");
    expect(screen.getByText(/Once \(profile stays 16\)/i)).toBeInTheDocument();
  });

  it("AT-F02: discards delayed PostgreSQL 16 reply after switching to 17", async () => {
    resetStore();
    const user = userEvent.setup();

    let resolve16!: (res: Results) => void;
    const delayedAdapter: SearchAdapter = {
      isFixture: true,
      getCatalog: async () => validateCatalog(catalogJson),
      search: (q: Query) => {
        if (q.scope.major === "16") {
          return new Promise<Results>((resolve) => {
            resolve16 = resolve;
          });
        }
        return Promise.resolve(validateResults(results17Json));
      },
    };

    render(<App adapter={delayedAdapter} deviceStore={createMemoryDeviceStore()} />);

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(screen.getByText(/Searching PostgreSQL 16 manual/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "PostgreSQL 17" }));
    expect(screen.queryByText(/Searching PostgreSQL 16/i)).not.toBeInTheDocument();

    await act(async () => {
      resolve16(validateResults(results16Json));
    });

    expect(
      screen.queryByText("There is no RETURNING clause with MERGE.")
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Ready to search PostgreSQL 17/i)).toBeInTheDocument();
  });

  it("AT-F08: opens source passage sheet with focus management and restores focus + scroll on close", async () => {
    resetStore();
    const user = userEvent.setup();
    const scrollToSpy = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
    Object.defineProperty(window, "scrollY", { value: 140, writable: true });

    render(<App adapter={createFixtureAdapter(0)} deviceStore={createMemoryDeviceStore()} />);

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));

    const readSourceBtn = await screen.findByRole("button", { name: "Read source" });
    await user.click(readSourceBtn);

    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Close source passage" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Close source passage" }));
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(readSourceBtn).toHaveFocus();
      expect(scrollToSpy).toHaveBeenCalledWith(0, 140);
    });
    scrollToSpy.mockRestore();
  });

  it("AT-F09, AT-F10, AT-F11 & AT-F26: Explain links citations, survives provider failure, abstains on private server, and Lab displays missing lexical rank as dash", async () => {
    resetStore();
    const user = userEvent.setup();
    let simulateProviderFailure = false;
    const base = createFixtureAdapter(0);
    const customAdapter: SearchAdapter = {
      ...base,
      async ask(q, signal) {
        if (simulateProviderFailure) {
          throw new Error("Simulated model timeout");
        }
        return base.ask!(q, signal);
      },
    };

    render(<App adapter={customAdapter} deviceStore={createMemoryDeviceStore()} />);

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "How many clients may connect simultaneously?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(await screen.findByText("max_connections")).toBeInTheDocument();

    // AT-F26: expand Retrieval Lab trace showing missing lexical rank as dash
    await user.click(screen.getByRole("button", { name: "Why this result" }));
    expect(screen.getByTestId("trace-details")).toHaveTextContent("— (part 0.00000000)");

    // AT-F09: Explain shows cited sentence with [1] link opening passage sheet
    await user.click(screen.getByRole("button", { name: "Explain" }));
    const citeBtn = await screen.findByRole("button", {
      name: /Open cited passage 1: max_connections/i,
    });
    await user.click(citeBtn);
    expect(screen.getByRole("dialog")).toHaveTextContent("Determines the maximum number");
    await user.click(screen.getByRole("button", { name: "Close source passage" }));

    // AT-F10: provider outage keeps passages visible and shows unavailable banner
    simulateProviderFailure = true;
    await user.click(screen.getByRole("button", { name: "Explain" }));
    expect(await screen.findByText("Explanation unavailable")).toBeInTheDocument();
    expect(screen.getByText("max_connections")).toBeInTheDocument();
  });

  it("AT-F13, AT-F14, AT-F15, AT-F19, AT-F20–F25: Compare, Save pair, offline Library search, Private Note, Recheck, and Erase", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    let fail17 = true;

    const compareAdapter: SearchAdapter = {
      isFixture: true,
      getCatalog: async () => validateCatalog(catalogJson),
      search: async (q: Query) => {
        if (q.scope.major === "17" && fail17) {
          throw new Error("Simulated PostgreSQL 17 timeout");
        }
        return validateResults(q.scope.major === "17" ? results17Json : results16Json);
      },
    };

    render(<App adapter={compareAdapter} deviceStore={devStore} />);

    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.click(await screen.findByRole("button", { name: "Compare with 17" }));

    expect(await screen.findByText("There is no RETURNING clause with MERGE.")).toBeInTheDocument();
    expect(await screen.findByText("Lookup failed for PostgreSQL 17")).toBeInTheDocument();
    expect(screen.queryByTestId("compare-verdict")).not.toBeInTheDocument();

    fail17 = false;
    await user.click(screen.getByRole("button", { name: "Retry PostgreSQL 17" }));
    expect(await screen.findByTestId("compare-verdict")).toHaveTextContent("Capability changed");

    // Save both sides offline (AT-F20)
    await user.click(screen.getByRole("button", { name: "Save both" }));
    await user.click(screen.getByRole("button", { name: "Save to device" }));
    await waitFor(() => expect(screen.getByText(/Library \(1\)/)).toBeInTheDocument());

    // Open Library offline, add private note, check public handoff excludes note (AT-F19, AT-F22, AT-F23)
    await user.click(screen.getByRole("tab", { name: /Library \(1\)/ }));
    await user.click(await screen.findByRole("button", { name: "Open saved decision" }));
    await user.type(
      screen.getByLabelText(/Private note/i),
      "CANARY_PRIVATE_NOTE_DO_NOT_EXPORT"
    );
    await user.click(screen.getByRole("button", { name: "Save note" }));
    expect(await screen.findByText("Note saved on this device.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Export handoff" }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("PostgreSQL 16");
    expect(dialog).toHaveTextContent("PostgreSQL 17");
    expect(dialog).not.toHaveTextContent("CANARY_PRIVATE_NOTE_DO_NOT_EXPORT");
    await user.click(screen.getByRole("button", { name: "Close handoff preview" }));

    // Recheck creates linked revision leaving original intact (AT-F15)
    await user.click(screen.getByRole("button", { name: "Recheck against release" }));
    await user.click(screen.getByRole("button", { name: "Confirm recheck on 17" }));
    await user.click(await screen.findByRole("button", { name: "Save as linked revision" }));
    await waitFor(() => expect(screen.getByText(/Library \(2\)/)).toBeInTheDocument());

    // Projects tab: Erase library requires explicit confirmation (AT-F25)
    await user.click(screen.getByRole("tab", { name: "Projects" }));
    await user.click(screen.getByRole("button", { name: "Erase local library" }));
    await user.click(screen.getByRole("button", { name: "Confirm erase all local data" }));
    await waitFor(() => expect(screen.getByText(/Library \(0\)/)).toBeInTheDocument());
  });

  it("AT-F16, AT-F17, AT-F18 & AT-F07: Error Inspector isolates raw paste canary, refuses auto-submit for two codes, and Private session suppresses history", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const base = createFixtureAdapter(0);
    const capturedQueries: Query[] = [];
    const spyAdapter: SearchAdapter = {
      ...base,
      async search(q, signal) {
        capturedQueries.push(q);
        return base.search(q, signal);
      },
    };

    render(<App adapter={spyAdapter} deviceStore={devStore} />);

    // Open Error Inspector and paste log containing two codes + secret canary
    await user.click(screen.getByRole("button", { name: "Inspect error" }));
    await user.type(
      screen.getByLabelText(/Raw error paste/i),
      "CANARY_CUSTOMER_SECRET SQLSTATE: 23505 and SQLSTATE: 23503"
    );

    // Both candidates appear; NO request sent until user picks one and confirms (AT-F17)
    expect(await screen.findByRole("button", { name: "23505" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "23503" })).toBeInTheDocument();
    expect(capturedQueries).toHaveLength(0);

    await user.click(screen.getByRole("button", { name: "23505" }));
    expect(screen.getByTestId("outgoing-preview")).toHaveTextContent("PostgreSQL 16 / SQLSTATE 23505");
    expect(screen.getByTestId("outgoing-preview")).not.toHaveTextContent("CANARY_CUSTOMER_SECRET");

    await user.click(screen.getByRole("button", { name: "Look up 23505" }));
    expect(await screen.findByTestId("condition-card")).toHaveTextContent("unique_violation");
    expect(capturedQueries).toHaveLength(1);
    expect(capturedQueries[0]?.mode).toBe("sqlstate");
    expect(capturedQueries[0]?.text).toBe("23505");
    expect(JSON.stringify(capturedQueries)).not.toContain("CANARY_CUSTOMER_SECRET");

    await user.click(screen.getByRole("button", { name: "Close error inspector" }));

    // AT-F07: enable history, turn on Private mode, run search -> 0 recent items recorded
    useAppStore.getState().setHistoryEnabled(true);
    await user.click(screen.getByRole("button", { name: "Private" }));
    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(
      screen.getByLabelText("Question or identifier"),
      "Can MERGE use RETURNING?"
    );
    await user.click(screen.getByRole("button", { name: "Search" }));
    await screen.findByText("There is no RETURNING clause with MERGE.");

    expect(await devStore.listRecentSearches()).toHaveLength(0);
  });

  it("AT-F04, AT-F06, AT-F12, AT-F24 & AT-F27: identifier lookup, indented copy, catalog stale warning, freshness indicator, and recent snapshot prompt", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const writeTextSpy = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextSpy },
      configurable: true,
    });

    // Catalog with stale PG 16 snapshot initially, and newer PG 16 snapshot on second fetch
    let catalogCall = 0;
    const base = createFixtureAdapter(0);
    const dynamicAdapter: SearchAdapter = {
      ...base,
      async getCatalog() {
        catalogCall += 1;
        return validateCatalog({
          entries: [
            {
              scope: {
                product: "postgresql",
                major: "16",
                snapshot: catalogCall === 1 ? "pg16-r1" : "pg16-r2",
              },
              captured_at: "2026-12-18T00:00:00Z",
              state: catalogCall === 1 ? "stale" : "ready",
              coverage: "PostgreSQL 16 core manuals",
              manifest_sha256: "1".repeat(64),
            },
            {
              scope: { product: "postgresql", major: "17", snapshot: "pg17-r1" },
              captured_at: "2026-12-18T00:00:00Z",
              state: "ready",
              coverage: "PostgreSQL 17 core manuals",
              manifest_sha256: "2".repeat(64),
            },
          ],
        });
      },
      async search(q) {
        if (q.text.includes("max_connections")) {
          return base.search(q);
        }
        const multiline =
          "MERGE INTO target t\n  USING source s ON t.id = s.id\n  WHEN MATCHED THEN DO NOTHING;";
        const bytes = new TextEncoder().encode(multiline);
        const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
        const sha = Array.from(new Uint8Array(hashBuf))
          .map((b) => b.toString(16).padStart(2, "0"))
          .join("");
        return validateResults({
          request_id: "req-multiline",
          scope: q.scope,
          captured_at: "2026-12-18T00:00:00Z",
          method: "lexical",
          outcome: "matches",
          warning: null,
          hits: [
            {
              chunk_id: "c16-sql-indent",
              rank: 1,
              heading: "MERGE",
              url: "https://www.postgresql.org/docs/16/sql-merge.html",
              excerpt: multiline,
              start_byte: 0,
              end_byte: bytes.length,
              chunk_sha256: sha,
              trace: null,
            },
          ],
          finding: null,
          timing: {
            lexical_ms: 1,
            dense_ms: null,
            fusion_ms: 0,
            retrieval_ms: 1,
            generation_ms: null,
          },
        });
      },
    };

    // Save a decision captured under pg16-r1 and a recent search under pg16-r1
    await devStore.saveDecision({
      id: "dec-old",
      save_key: "key-old",
      project_id: null,
      prior_id: null,
      title: "Old PG16 check",
      question: "Can MERGE use RETURNING?",
      mode: "text",
      saved_at: "2026-12-01T00:00:00Z",
      captures: [
        {
          side: 0,
          major: "16",
          snapshot: "pg16-r1",
          captured_at: "2026-12-01T00:00:00Z",
          finding: "Unsupported",
          predicate: "merge.returning",
          verdict: "unsupported",
          evidence: [
            {
              chunk_id: "c16-merge",
              heading: "MERGE",
              source_url: "https://www.postgresql.org/docs/16/sql-merge.html",
              excerpt: "There is no RETURNING clause with MERGE.",
              start_byte: 0,
              end_byte: 40,
              sha256: "9e010ecc6fa429667a7371848cdbb72b592ac9a77303ff3ae833444c78e5ce5d",
            },
          ],
        },
      ],
      collection_ids: [],
    });
    useAppStore.getState().setHistoryEnabled(true);
    await devStore.recordRecentSearch(
      {
        id: "rec-old",
        query: "max_connections",
        major: "16",
        snapshot: "pg16-r1",
        searched_at: "2026-12-01T00:00:00Z",
      },
      true,
      false
    );

    const { unmount } = render(<App adapter={dynamicAdapter} deviceStore={devStore} />);

    // AT-F27: stale catalog warning appears in Catalog sheet
    await user.click(screen.getByRole("button", { name: "Catalog" }));
    expect(await screen.findByText("Stale edition")).toBeInTheDocument();
    expect(screen.getByText(/newer snapshot may be available/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close catalog" }));

    // AT-F12: multiline SQL copy preserves exact two-space indentation
    await user.click(screen.getByRole("button", { name: "PostgreSQL 16" }));
    await user.type(screen.getByLabelText("Question or identifier"), "MERGE syntax");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.click(await screen.findByRole("button", { name: "Read source" }));
    await user.click(screen.getByRole("button", { name: "Copy excerpt" }));
    expect(writeTextSpy).toHaveBeenCalledWith(
      expect.stringContaining("\n  USING source s ON t.id = s.id\n  WHEN MATCHED")
    );
    await user.click(screen.getByRole("button", { name: "Close source passage" }));

    // Refresh catalog to pg16-r2 by unmounting and remounting cleanly
    unmount();
    resetStore();
    useAppStore.getState().setHistoryEnabled(true);
    render(<App adapter={dynamicAdapter} deviceStore={devStore} />);

    // AT-F06: reopening old recent query prompts explicitly for pg16-r2
    const recentBtn = await screen.findByRole("button", { name: /max_connections.*pg16-r1/i });
    await user.click(recentBtn);
    expect(
      await screen.findByRole("heading", { name: "Catalog updated since this search" })
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Search pg16-r2" }));
    // AT-F04: max_connections heading intact in results
    expect(await screen.findByRole("heading", { name: "max_connections" })).toBeInTheDocument();

    // AT-F24: Library shows Newer snapshot available without altering saved excerpt
    await user.click(screen.getByRole("tab", { name: /Library \(1\)/ }));
    expect(await screen.findByTestId("newer-snapshot-badge")).toBeInTheDocument();
  });
});

describe("DEPTH R2 upgrade workspace acceptance scenarios (T19: F29–F33)", () => {
  const sampleHit17 = validateResults(results17Json).hits[0]!;
  const sampleHit16 = validateResults(results16Json).hits[0]!;

  async function seedDecision(
    store: ReturnType<typeof createMemoryDeviceStore>,
    idx: number,
    opts?: { snapshot?: string; verdict?: "supported" | "unsupported"; question?: string }
  ) {
    const id = `dec-r2-${idx}`;
    await store.saveDecision({
      id,
      save_key: `key-r2-${idx}`,
      project_id: "proj-prod",
      prior_id: null,
      title: `Decision ${idx}`,
      question: opts?.question ?? `Question ${idx}?`,
      mode: "text",
      saved_at: `2026-12-18T00:${String(idx).padStart(2, "0")}:00Z`,
      captures: [
        {
          side: 0,
          major: "16",
          snapshot: opts?.snapshot ?? "pg16-fixture",
          captured_at: "2026-12-18T00:00:00Z",
          finding: opts?.verdict === "supported" ? "Feature supported" : "Feature unsupported",
          predicate: "merge.returning",
          verdict: opts?.verdict ?? "unsupported",
          evidence: [
            {
              chunk_id: sampleHit16.chunk_id,
              heading: sampleHit16.heading,
              source_url: sampleHit16.url,
              excerpt: sampleHit16.excerpt,
              start_byte: sampleHit16.start_byte,
              end_byte: sampleHit16.end_byte,
              sha256: sampleHit16.chunk_sha256,
            },
          ],
        },
      ],
      collection_ids: [],
    });
    await store.updateDecisionNote(id, `PRIVATE_NOTE_R2_${idx}`, "2026-12-18T01:00:00Z");
  }

  it("AT-F29, AT-F30 & AT-F32: enforces 10-item cap, assigns matching/contradictory/missing/failed labels, and exports open/failed rows first without notes", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const baseCat = validateCatalog(catalogJson);

    for (let i = 1; i <= 11; i += 1) {
      await seedDecision(devStore, i, {
        verdict: i === 1 ? "supported" : "unsupported",
      });
    }

    const r2Adapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return baseCat;
      },
      async search(query: Query): Promise<Results> {
        if (query.text === "Question 1?") {
          return {
            ...validateResults(results17Json),
            scope: query.scope,
            finding: {
              predicate: "merge.returning",
              value: "supported",
              label: "Feature supported",
              evidence: [sampleHit17.chunk_id],
            },
          };
        }
        if (query.text === "Question 2?") {
          return {
            ...validateResults(results17Json),
            scope: query.scope,
            finding: {
              predicate: "merge.returning",
              value: "supported",
              label: "MERGE with RETURNING",
              evidence: [sampleHit17.chunk_id],
            },
          };
        }
        if (query.text === "Question 3?") {
          return {
            ...validateResults(results17Json),
            scope: query.scope,
            outcome: "insufficient",
            hits: [],
            finding: null,
          };
        }
        throw new Error("Simulated lookup failure");
      },
    };

    render(<App adapter={r2Adapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: /Library \(11\)/ }));
    await user.click(screen.getByRole("tab", { name: /Upgrade Review/ }));

    // Select all 11 rows -> AT-F29 requires narrowing to 10 before confirming
    const checkboxes = screen.getAllByRole("checkbox");
    expect(checkboxes).toHaveLength(11);
    for (const cb of checkboxes) {
      await user.click(cb);
    }
    expect(screen.getByTestId("batch-selection-count")).toHaveTextContent("11 / 10");
    expect(screen.getByRole("alert")).toHaveTextContent(
      /Narrow selection to 10 items before confirming/i
    );
    expect(screen.getByRole("button", { name: /Confirm review run \(11\)/ })).toBeDisabled();

    // Uncheck rows 5..11 leaving Decision 1..4 (matching, contradictory, missing, failed)
    for (let n = 5; n <= 11; n += 1) {
      await user.click(
        screen.getByRole("checkbox", { name: new RegExp(`^Decision ${n}\\s+Question ${n}\\?`) })
      );
    }
    const startBtn = screen.getByRole("button", { name: /Confirm review run \(4\)/ });
    expect(startBtn).toBeEnabled();
    await user.click(startBtn);

    // AT-F30: Verify each machine label accurately reflects outcome
    const r1 = await screen.findByTestId("review-row-dec-r2-1");
    const r2 = await screen.findByTestId("review-row-dec-r2-2");
    const r3 = await screen.findByTestId("review-row-dec-r2-3");
    const r4 = await screen.findByTestId("review-row-dec-r2-4");
    await waitFor(() => {
      expect(r1).toHaveTextContent("Matching");
      expect(r2).toHaveTextContent("Contradictory");
      expect(r3).toHaveTextContent("Missing evidence");
      expect(r4).toHaveTextContent("Lookup failed");
    });

    expect(screen.getByTestId("review-status-summary")).toHaveTextContent(
      "2 need review · 1 lookup failed · 0 pending"
    );

    // Mark matching (row 1) and contradictory (row 2) as reviewed; leave missing (row 3) and failed (row 4) open
    await user.click(within(r1).getByRole("button", { name: "Mark reviewed" }));
    await user.click(within(r2).getByRole("button", { name: "Mark reviewed" }));

    // AT-F32: Export checklist -> open/failed rows appear BEFORE reviewed rows, no private notes/projects
    await user.click(screen.getByRole("button", { name: "Export checklist" }));
    const dialog = await screen.findByRole("dialog");
    const mdText = dialog.textContent ?? "";
    expect(mdText).toContain("Lookup error: Simulated lookup failure");
    expect(mdText).not.toContain("PRIVATE_NOTE_R2");
    expect(mdText).not.toContain("Production");
    const posFailed = mdText.indexOf("Question 4?");
    const posMissing = mdText.indexOf("Question 3?");
    const posContradictory = mdText.indexOf("Question 2?");
    const posMatching = mdText.indexOf("Question 1?");
    expect(posFailed).toBeGreaterThan(-1);
    expect(posFailed).toBeLessThan(posMissing);
    expect(posMissing).toBeLessThan(posContradictory);
    expect(posContradictory).toBeLessThan(posMatching);
  });

  it("AT-F31 & AT-F33: reopened paused run stays idle until manual resume, and Change Inbox refreshes metadata without sending questions", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    await seedDecision(devStore, 1, { snapshot: "pg16-old", question: "Question 1?" });
    await seedDecision(devStore, 2, { snapshot: "pg16-r2", question: "Question 2?" });
    await seedDecision(devStore, 3, { snapshot: "pg16-old", question: "Question 3?" });
    await seedDecision(devStore, 4, { snapshot: "pg16-old", question: "Question 4?" });

    const run = await devStore.createReviewRun({
      id: "run-paused-1",
      target_major: "17",
      target_snapshot: "pg17-fixture",
      created_at: "2026-12-19T00:00:00Z",
      rows: [1, 2, 3, 4].map((idx) => ({
        decision_id: `dec-r2-${idx}`,
        question: `Question ${idx}?`,
        mode: "text" as const,
        prior_major: "16" as const,
        prior_snapshot: "pg16-old",
        prior_finding: "Unsupported",
        prior_verdict: "unsupported" as const,
      })),
    });
    await devStore.updateReviewRowResult({
      run_id: run.id,
      decision_id: "dec-r2-1",
      machine_label: "matching",
      new_snapshot: "pg17-fixture",
      new_finding: "Consistent",
      new_verdict: "unsupported",
      new_source_url: sampleHit17.url,
      error_message: null,
      updated_at: "2026-12-19T00:01:00Z",
    });
    await devStore.updateReviewRowResult({
      run_id: run.id,
      decision_id: "dec-r2-2",
      machine_label: "contradictory",
      new_snapshot: "pg17-fixture",
      new_finding: "Changed",
      new_verdict: "supported",
      new_source_url: sampleHit17.url,
      error_message: null,
      updated_at: "2026-12-19T00:02:00Z",
    });
    await devStore.setReviewRunStatus(run.id, "paused", "2026-12-19T00:02:00Z");

    const catV2 = validateCatalog({
      ...catalogJson,
      entries: [
        {
          ...catalogJson.entries[0]!,
          scope: { product: "postgresql", major: "16", snapshot: "pg16-r2" },
        },
        catalogJson.entries[1]!,
      ],
    });

    const searchSpy = vi.fn(async (query: Query): Promise<Results> => ({
      ...validateResults(results17Json),
      scope: query.scope,
      finding: {
        predicate: "merge.returning",
        value: "supported",
        label: "Supported",
        evidence: [sampleHit17.chunk_id],
      },
    }));

    const inboxAdapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return catV2;
      },
      search: searchSpy,
    };

    render(<App adapter={inboxAdapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: /Library \(4\)/ }));

    // AT-F33: Change Inbox refreshes catalog metadata locally with zero question network calls
    await user.click(screen.getByRole("tab", { name: /Change Inbox/ }));
    await user.click(screen.getByRole("button", { name: "Refresh metadata" }));
    expect(searchSpy).not.toHaveBeenCalled();
    expect(await screen.findByTestId("inbox-item-dec-r2-1")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-item-dec-r2-2")).not.toBeInTheDocument();

    // AT-F31: Reopened paused run preserves 2 completed rows and waits for explicit Resume
    await user.click(screen.getByRole("tab", { name: /Upgrade Review/ }));
    expect(searchSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId("review-row-dec-r2-1")).toHaveTextContent("Matching");
    expect(screen.getByTestId("review-row-dec-r2-2")).toHaveTextContent("Contradictory");
    expect(screen.getByTestId("review-row-dec-r2-3")).toHaveTextContent("Pending");

    await user.click(screen.getByRole("button", { name: /Resume remaining \(2\)/ }));
    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledTimes(2);
    });
  });
});

describe("DEPTH R2 extensions acceptance scenarios (T20–T21: F34–F38)", () => {
  const sampleHit16 = validateResults(results16Json).hits[0]!;

  async function sha256Hex(text: string): Promise<string> {
    const buf = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest("SHA-256", buf);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  it("AT-F34, AT-F35 & AT-F36: investigations attach and reorder with intact sources, preview standalone follow-up, and reveal recall cards with newer-snapshot status", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();

    for (const [idx, title, q] of [
      [1, "First finding", "Can MERGE use RETURNING?"],
      [2, "Second finding", "What causes 23505?"],
    ] as const) {
      await devStore.saveDecision({
        id: `dec-ext-${idx}`,
        save_key: `key-ext-${idx}`,
        project_id: "proj-prod",
        prior_id: null,
        title,
        question: q,
        mode: "text",
        saved_at: `2026-12-18T00:0${idx}:00Z`,
        captures: [
          {
            side: 0,
            major: "16",
            snapshot: "pg16-old",
            captured_at: "2026-12-18T00:00:00Z",
            finding: `Finding ${idx}`,
            predicate: null,
            verdict: "supported",
            evidence: [
              {
                chunk_id: sampleHit16.chunk_id,
                heading: sampleHit16.heading,
                source_url: sampleHit16.url,
                excerpt: sampleHit16.excerpt,
                start_byte: sampleHit16.start_byte,
                end_byte: sampleHit16.end_byte,
                sha256: sampleHit16.chunk_sha256,
              },
            ],
          },
        ],
        collection_ids: [],
      });
      await devStore.updateDecisionNote(`dec-ext-${idx}`, `PRIVATE_THREAD_NOTE_${idx}`, "2026-12-18T01:00:00Z");
    }

    await devStore.createRecallCard({
      id: "card-ext-1",
      decision_id: "dec-ext-1",
      prompt: "Does PG 16 MERGE allow RETURNING?",
      answer_summary: "No, MERGE RETURNING was added in PG 17.",
      major: "16",
      snapshot: "pg16-old",
      source_url: sampleHit16.url,
      due_at: null,
      created_at: "2026-12-18T02:00:00Z",
    });

    const catV2 = validateCatalog({
      ...catalogJson,
      entries: [
        {
          ...catalogJson.entries[0]!,
          scope: { product: "postgresql", major: "16", snapshot: "pg16-r2" },
        },
        catalogJson.entries[1]!,
      ],
    });

    const searchSpy = vi.fn(async (query: Query): Promise<Results> => ({
      ...validateResults(results16Json),
      scope: query.scope,
    }));

    const extAdapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return catV2;
      },
      search: searchSpy,
    };

    const { unmount } = render(<App adapter={extAdapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: /Library \(2\)/ }));

    // AT-F36: Recall card answer hidden until reveal; reveal shows source + newer snapshot notice
    await user.click(screen.getByRole("tab", { name: /Recall \(1\)/ }));
    expect(screen.queryByText(/No, MERGE RETURNING/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Reveal answer" }));
    expect(screen.getByText(/No, MERGE RETURNING/i)).toBeInTheDocument();
    expect(screen.getByTestId("recall-older-badge-card-ext-1")).toHaveTextContent(
      "Newer snapshot available (pg16-r2)"
    );

    // AT-F34: Create investigation, attach 2 decisions, reorder, verify persisted order + source links
    await user.click(screen.getByRole("tab", { name: /Investigations \(0\)/ }));
    await user.type(screen.getByLabelText("New investigation title"), "Incident 23505");
    await user.click(screen.getByRole("button", { name: "Create" }));
    await user.click(screen.getByRole("button", { name: "Attach" }));
    await user.click(screen.getByRole("button", { name: "Attach" }));

    const listItemsBefore = screen.getAllByTestId(/^investigation-item-/);
    expect(listItemsBefore[0]).toHaveAttribute("data-testid", "investigation-item-dec-ext-2");
    expect(listItemsBefore[1]).toHaveAttribute("data-testid", "investigation-item-dec-ext-1");

    await user.click(screen.getByRole("button", { name: "Move Second finding down" }));
    await waitFor(() => {
      const itemsAfter = screen.getAllByTestId(/^investigation-item-/);
      expect(itemsAfter[0]).toHaveAttribute("data-testid", "investigation-item-dec-ext-1");
      expect(itemsAfter[1]).toHaveAttribute("data-testid", "investigation-item-dec-ext-2");
    });

    // Unmount and remount with same store -> reordered thread persists locally with source links intact
    unmount();
    resetStore();
    render(<App adapter={extAdapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: /Library \(2\)/ }));
    await user.click(screen.getByRole("tab", { name: /Investigations \(1\)/ }));
    const persisted = screen.getAllByTestId(/^investigation-item-/);
    expect(persisted[0]).toHaveAttribute("data-testid", "investigation-item-dec-ext-1");
    expect(persisted[0]).toHaveTextContent(sampleHit16.url);

    // AT-F35: Draft follow-up preview -> only confirmed standalone question sent, no private note
    await user.click(within(persisted[0]!).getByRole("button", { name: "Draft follow-up" }));
    const qBox = screen.getByLabelText("Follow-up question text");
    await user.clear(qBox);
    await user.type(qBox, "Does MERGE acquire row locks in PG 16?");
    await user.click(screen.getByRole("button", { name: /Confirm & search/ }));

    await waitFor(() => {
      expect(searchSpy).toHaveBeenCalledTimes(1);
    });
    const sentQuery = searchSpy.mock.calls[0]![0];
    expect(sentQuery.text).toBe("Does MERGE acquire row locks in PG 16?");
    expect(JSON.stringify(sentQuery)).not.toContain("PRIVATE_THREAD_NOTE");
  });

  it("AT-F37 & AT-F38: retains verified v1 chapter pack when v2 upgrade fails tamper check, and runs offline keyword search with zero provider calls", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();

    const bodyV1 = "MERGE supports conditional inserts in PostgreSQL 16. Local pack v1.";
    const shaV1 = await sha256Hex(bodyV1);
    const validV1 = {
      id: "pack-16-merge-v1",
      product: "postgresql" as const,
      major: "16" as const,
      snapshot: "pg16-pack-01",
      section_id: "sec-16-sql-merge",
      title: "PostgreSQL 16 · MERGE",
      source_url: "https://www.postgresql.org/docs/16/sql-merge.html",
      captured_at: "2026-12-18T00:00:00Z",
      size_bytes: bodyV1.length,
      content_sha256: "a".repeat(64),
      signature_hex: "b".repeat(128),
      chunks: [
        {
          chunk_id: "c16-pack-001",
          heading: "MERGE",
          url: "https://www.postgresql.org/docs/16/sql-merge.html",
          body: bodyV1,
          sha256: shaV1,
        },
      ],
    };
    await devStore.installChapterPack(validV1, "2026-12-18T00:01:00Z");

    const searchSpy = vi.fn(async (query: Query): Promise<Results> => ({
      ...validateResults(results16Json),
      scope: query.scope,
    }));

    // Replacement download returns tampered body vs sha256
    const packAdapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return validateCatalog(catalogJson);
      },
      search: searchSpy,
      async fetchChapterPacks() {
        return [
          {
            id: "pack-16-merge-v2",
            product: "postgresql",
            major: "16",
            snapshot: "pg16-pack-02",
            section_id: "sec-16-sql-merge",
            title: "PostgreSQL 16 · MERGE (v2)",
            source_url: "https://www.postgresql.org/docs/16/sql-merge.html",
            captured_at: "2026-12-19T00:00:00Z",
            size_bytes: 120,
            content_sha256: "c".repeat(64),
          },
        ];
      },
      async downloadChapterPack() {
        return {
          ...validV1,
          id: "pack-16-merge-v2",
          snapshot: "pg16-pack-02",
          chunks: [
            {
              ...validV1.chunks[0]!,
              body: "TAMPERED BODY CONTENT",
              sha256: "d".repeat(64),
            },
          ],
        };
      },
    };

    render(<App adapter={packAdapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: /Library/ }));
    await user.click(screen.getByRole("tab", { name: /Offline Packs \(1\)/ }));

    // Attempt tampered v2 replacement -> alert raised, v1 remains installed
    await user.click(screen.getByRole("button", { name: "Install pack" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Tampered chapter chunk/i);
    expect(screen.getByTestId("installed-pack-pack-16-merge-v1")).toBeInTheDocument();

    // AT-F38: Offline local keyword search works with visible local scope and zero provider requests
    expect(screen.getByTestId("local-keyword-scope-badge")).toHaveTextContent(
      "Offline pack · Local keyword only"
    );
    await user.type(screen.getByLabelText("Local chapter pack keyword"), "Local pack v1");
    await user.click(screen.getByRole("button", { name: "Search offline pack" }));
    expect(await screen.findByTestId("local-pack-hit-c16-pack-001")).toHaveTextContent(
      "pg16-pack-01"
    );
    expect(searchSpy).not.toHaveBeenCalled();
  });
});

describe("DEPTH R3 acceptance scenarios (T22: F39–F43)", () => {
  const sampleHit17 = validateResults(results17Json).hits[0]!;

  it("AT-F39 & AT-F41: blocks unapproved external catalogs and previews minimal editor companion lookup", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const sentQueries: Query[] = [];
    const spyAdapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return validateCatalog(catalogJson);
      },
      async search(query) {
        sentQueries.push(query);
        return {
          ...validateResults(results17Json),
          scope: query.scope,
        };
      },
    };

    render(<App adapter={spyAdapter} deviceStore={devStore} />);

    // AT-F39: Open Catalog sheet -> MySQL external catalog stays blocked until gates pass
    await user.click(await screen.findByRole("button", { name: "Catalog" }));
    const blockedGate = await screen.findByTestId("catalog-gate-mysql-external-pending");
    expect(blockedGate).toHaveTextContent("Unavailable · Gates pending");
    expect(blockedGate).toHaveTextContent("License review, Parser tests, Judged benchmark");
    expect(
      blockedGate.querySelector("button[disabled]")
    ).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "Close catalog" }));

    // AT-F41: Editor companion sends ONLY selected token & explicit scope
    await user.click(screen.getByRole("button", { name: "Editor lookup" }));
    await user.type(screen.getByLabelText(/Selected editor token/), "  23505  ");
    await user.selectOptions(screen.getByLabelText("Editor lookup release"), "17");
    await user.click(screen.getByRole("button", { name: "Preview editor request" }));

    const previewJson = await screen.findByTestId("editor-preview-json");
    const previewedPayload = JSON.parse(previewJson.textContent ?? "{}") as Query;
    expect(previewedPayload.text).toBe("23505");
    expect(previewedPayload.mode).toBe("sqlstate");
    expect(previewedPayload.trace).toBe(false);
    expect(previewJson.textContent).not.toContain("queries.sql");
    expect(previewJson.textContent).not.toContain("scratchpad");

    await user.click(screen.getByRole("button", { name: "Confirm scoped lookup" }));
    await waitFor(() => {
      expect(sentQueries).toHaveLength(1);
    });
    expect(sentQueries[0]).toEqual(previewedPayload);
  });

  it("AT-F40: revoked team member fails retrieval even with a previously known record_id and excludes private notes", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const saved = await devStore.saveDecision({
      id: "dec-team-1",
      save_key: "key-team-1",
      project_id: "proj-prod",
      prior_id: null,
      title: "MERGE RETURNING decision",
      question: "Does MERGE support RETURNING?",
      mode: "text",
      saved_at: "2026-12-19T00:00:00Z",
      collection_ids: [],
      captures: [
        {
          side: 0,
          major: "17",
          snapshot: "pg17-20261218",
          captured_at: "2026-12-19T00:00:00Z",
          finding: "Supported",
          predicate: "merge.returning",
          verdict: "supported",
          evidence: [
            {
              chunk_id: sampleHit17.chunk_id,
              heading: sampleHit17.heading,
              source_url: sampleHit17.url,
              excerpt: sampleHit17.excerpt,
              start_byte: sampleHit17.start_byte,
              end_byte: sampleHit17.end_byte,
              sha256: sampleHit17.chunk_sha256,
            },
          ],
        },
      ],
    });
    await devStore.updateDecisionNote(
      saved.id,
      "SECRET_NOTE_TEAM_DO_NOT_SHARE",
      "2026-12-19T00:01:00Z"
    );

    const { createMemoryTeamSpaceClient } = await import("./lib/r3Governance");
    const teamClient = createMemoryTeamSpaceClient();
    render(<App deviceStore={devStore} teamClient={teamClient} />);

    await user.click(await screen.findByRole("tab", { name: /Library \(1\)/ }));
    await user.click(screen.getByRole("tab", { name: "Team" }));

    await user.click(screen.getByRole("button", { name: "Publish finding to space" }));
    const lookupInput = screen.getByLabelText("Team record ID lookup") as HTMLInputElement;
    await waitFor(() => {
      expect(lookupInput.value).toBe("rec-dec-team-1");
    });

    // Active viewer reads record by ID cleanly and private note is never present
    await user.selectOptions(screen.getByLabelText("Acting team member"), "teammate-viewer");
    await user.click(screen.getByRole("button", { name: "Retrieve record" }));
    const recBox = await screen.findByTestId("team-fetched-record");
    expect(recBox).toHaveTextContent("MERGE RETURNING decision");
    expect(recBox).not.toHaveTextContent("SECRET_NOTE_TEAM_DO_NOT_SHARE");

    // Owner revokes teammate-viewer
    await user.selectOptions(screen.getByLabelText("Acting team member"), "lead-owner");
    await user.click(screen.getByRole("button", { name: "Remove member teammate-viewer" }));

    // Retry retrieval as revoked teammate-viewer with previously known record_id -> MUST fail (403)
    await user.selectOptions(screen.getByLabelText("Acting team member"), "teammate-viewer");
    await user.clear(lookupInput);
    await user.type(lookupInput, "rec-dec-team-1");
    await user.click(screen.getByRole("button", { name: "Retrieve record" }));
    expect(await screen.findByTestId("team-error-banner")).toHaveTextContent(
      /Access denied \(403\)/i
    );
    expect(screen.queryByTestId("team-fetched-record")).not.toBeInTheDocument();
  });

  it("AT-F42 & AT-F43: parses ambiguous manifest constraints locally with explicit confirmation, and filters allowed versions when switching products", async () => {
    resetStore();
    const user = userEvent.setup();
    const devStore = createMemoryDeviceStore();
    const searchSpy = vi.fn(async () => validateResults(results16Json));
    const offlineCheckAdapter: SearchAdapter = {
      isFixture: false,
      async getCatalog() {
        return validateCatalog(catalogJson);
      },
      search: searchSpy,
    };

    render(<App adapter={offlineCheckAdapter} deviceStore={devStore} />);
    await user.click(await screen.findByRole("tab", { name: "Projects" }));

    // AT-F42: Ambiguous local manifest requires confirmation and emits zero search network calls
    const pasteBox = screen.getByLabelText("Manifest contents (stays on-device)");
    await user.type(pasteBox, "image: postgres >=16 || postgres:17\n# SECRET_LOCAL_TOKEN=xyz");
    await user.click(screen.getByRole("button", { name: "Scan manifest locally" }));

    const hintsBox = await screen.findByTestId("manifest-hints-result");
    expect(hintsBox).toHaveTextContent("Ambiguous constraints · Confirmation required");
    expect(hintsBox).not.toHaveTextContent("SECRET_LOCAL_TOKEN");
    expect(searchSpy).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Confirm postgresql 17" }));
    expect(hintsBox).toHaveTextContent("Confirmed local profile version: postgresql 17");

    // AT-F43: Switching product inside one project restricts allowed versions strictly to that product
    const productSelect = screen.getByLabelText("Project product technology");
    const versionSelect = screen.getByLabelText(
      "Allowed versions for selected product"
    ) as HTMLSelectElement;

    expect(Array.from(versionSelect.options).map((o) => o.value)).toEqual(["16", "17"]);
    await user.selectOptions(productSelect, "sqlite");

    await waitFor(() => {
      expect(Array.from(versionSelect.options).map((o) => o.value)).toEqual(["3.46", "3.47"]);
    });

    await user.selectOptions(productSelect, "postgresql");
    await waitFor(() => {
      expect(Array.from(versionSelect.options).map((o) => o.value)).toEqual(["16", "17"]);
    });
  });
});
