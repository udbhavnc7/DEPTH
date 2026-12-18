# Project brief

**Owner decision.** Option A is selected. This package is a design and implementation plan. The technical input is the five-page DEPTH blueprint, edition November 2026. Scope additions and targets below are design decisions.

## Opportunity

A manual often documents many adjacent capabilities. A plausible sentence can cite the right product and the wrong version. DEPTH should make that mistake difficult to ship and easy to spot in review. The primary artifact is a saved, versioned decision with evidence.

## Deliverables

1. One Android and iOS client with a local library and no required account.
2. One Rust HTTP service with first-party Lua ranking modules and an independent indexing CLI.
3. Two frozen English manual snapshots with manifest, source notices, test judgments and repeatable evaluation.
4. A retrieval trace view that explains rank and latency without exposing hidden model reasoning.
5. A mobile release report with real sizes, cold starts, privacy tests and benchmark failures.

## Decisions and consequences

| Decision | Benefit | Cost and mitigation |
| --- | --- | --- |
| React in a Tauri system WebView | Reuse CSS and components on two platforms | Test keyboard, back, selection and display scaling on devices early |
| Server indexing | Small initial phone install | New searches need service availability. Save selected evidence locally |
| Lua for query behaviour | Fast iteration and repeatable algorithm tests | Keep bulk arrays in Rust and measure boundary costs |
| Early anonymous use | Immediate value | No automatic restoration after uninstall. Provide explicit export |
| Two English manuals | A credible comparison benchmark | Clearly flag all unsupported products and releases |

## First demonstration

Start with a production profile pinned to 16. Search for MERGE with RETURNING. Open proof and compare with 17. Save the pair and switch to airplane mode. Reopen it. Return online and inspect 23505 with a fake log. Finish by requesting an unsupported version and showing how DEPTH prevents an invented answer.
