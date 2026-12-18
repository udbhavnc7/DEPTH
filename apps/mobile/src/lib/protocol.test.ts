import { describe, expect, it } from "vitest";
import abstain from "../../../../contracts/examples/abstain.json";
import answer16 from "../../../../contracts/examples/answer16.json";
import answer17 from "../../../../contracts/examples/answer17.json";
import catalog from "../../../../contracts/examples/catalog.json";
import errorLookup from "../../../../contracts/examples/error_lookup.json";
import query16 from "../../../../contracts/examples/query16.json";
import query17 from "../../../../contracts/examples/query17.json";
import results16 from "../../../../contracts/examples/results16.json";
import results17 from "../../../../contracts/examples/results17.json";
import retired from "../../../../contracts/examples/retired.json";
import {
  validateAnswer,
  validateApiError,
  validateCatalog,
  validateQuery,
  validateResults,
} from "./protocol";

describe("protocol contracts (T02)", () => {
  it("validates all 10 checked-in example fixtures", () => {
    expect(validateCatalog(catalog).entries).toHaveLength(2);
    expect(validateQuery(query16).scope.major).toBe("16");
    expect(validateQuery(query17).scope.major).toBe("17");
    expect(validateQuery(errorLookup).mode).toBe("sqlstate");
    expect(validateResults(results16).hits[0]?.chunk_id).toBe("c16-merge");
    expect(validateResults(results17).hits[0]?.chunk_id).toBe("c17-merge");
    expect(validateAnswer(answer16).status).toBe("grounded");
    expect(validateAnswer(answer17).status).toBe("grounded");
    expect(validateAnswer(abstain).status).toBe("abstained");
    expect(validateApiError(retired).code).toBe("snapshot_retired");
  });

  it("rejects bad scopes, extra fields, cross-version hits, and bad citations", () => {
    expect(() =>
      validateQuery({
        ...query16,
        scope: { ...query16.scope, major: "18" },
      })
    ).toThrow();

    expect(() =>
      validateQuery({
        ...errorLookup,
        notes: "do not send",
      })
    ).toThrow();

    expect(() =>
      validateQuery({
        ...errorLookup,
        text: "23505 private log",
      })
    ).toThrow();

    const crossVersion = structuredClone(results16);
    crossVersion.hits[0]!.url = results17.hits[0]!.url;
    expect(() => validateResults(crossVersion)).toThrow();

    const missingCitation = structuredClone(answer17);
    missingCitation.claims[0]!.evidence = ["absent"];
    expect(() => validateAnswer(missingCitation)).toThrow();

    const invalidAbstain = structuredClone(abstain) as Record<string, unknown>;
    invalidAbstain.claims = answer16.claims;
    expect(() => validateAnswer(invalidAbstain)).toThrow();
  });
});
