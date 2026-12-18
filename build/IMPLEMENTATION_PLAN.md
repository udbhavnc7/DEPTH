# Implementation sequence

## First milestone

Create a vertical slice for one question across two releases. Start with the schema examples, make the two views work offline in a development fixture mode, then replace the fixture adapter with actual indexed manual sections. Label fixture mode visibly and exclude it from release builds. A working demo must open real cited text and reject injected cross-release hits.

## Work packages

| Order | Main work | Dependency | Completion artifact |
| --- | --- | --- | --- |
| 1 | Toolchains, mobile shell, selected controls, two-device proof | Signing/test access | Device matrix and initial size |
| 2 | Protocol DTOs, snapshot loader, miniature corpus and two scoped indexes | Contract | Passing two-release canary |
| 3 | Lua scoring, exact scan, RRF, trace and negative cases | Scope checks | Reproducible ranking fixture |
| 4 | Full import, source audit, judgments and development metrics | Importer and benchmark protocol | Frozen development report |
| 5 | Profiles, search, reader, compare, error lookup and Lab | Stable wire format | Device journey A and B |
| 6 | SQLite library, offline mode, recheck, notes and handoff | Source identity | Restart and rollback proof |
| 7 | Optional explanation adapter and citation validation | Stable search and evidence pack | Prompt regression report |
| 8 | Independent evaluation, compatibility tests and accessibility review | Frozen build | Release scorecard and rollout decision |

Write source judgments while mobile integration proceeds. Keep changes to algorithms separate from visual changes so measured regressions have an identifiable cause.

## Definition of done per change

Name feature and test IDs. Ship a happy path, failure case, privacy check and accessibility check where applicable. Update affected schemas, fixtures and user copy together. Report exactly which checks ran and which remain blocked. Never claim performance from examples.
