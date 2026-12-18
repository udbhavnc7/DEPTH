# DEPTH

**Version-aware search for developer decisions** · Planning edition 1.0 · 18 December 2026

Start with a real question. Can MERGE use RETURNING on the release we deploy? Inspect the relevant passage, compare PostgreSQL 16 and 17, save the evidence and recheck it before an upgrade.

This is a requirements and build package. It includes a master PRD, ten feature PRDs, 43 traceable capabilities, a staged backlog, wire contracts, SQL baselines and an offline checker. The app, indexes, trained models, published benchmarks and signing credentials are outside this package.

## Where to start

1. **Product** · Read the [master PRD](PRD.md), [release scope](product/MVP.md) and [roadmap](ROADMAP.md). The feature register separates 28 R1 requirements from 10 R2 and 5 R3 options.
2. **Design** · Open the [screen inventory](design/SCREENS.md), [flows](design/UI_UX.md) and [visual tokens](design/DESIGN_SYSTEM.md). The companion PDF shows conceptual layouts.
3. **Engineering** · Read [Option A](engineering/TECH_STACK.md), [architecture](engineering/ARCHITECTURE.md), [API](engineering/API_SPEC.md) and [implementation plan](build/IMPLEMENTATION_PLAN.md). Begin with T01 in the [backlog](build/TASKS.md).
4. **Quality** · Run the [package checks](operations/SETUP.md). Use the [test matrix](product/ACCEPTANCE_CRITERIA.md) to verify future product work.
5. **Coding assistants** · Start from [AGENTS.md](AGENTS.md) and [CLAUDE.md](CLAUDE.md). The first milestone is a real two-version proof, with no provider dependency.

## Files for implementation

- [OpenAPI proposal](contracts/openapi.yaml), [device SQLite](contracts/device.sql), [server SQLite](contracts/server.sql) and [offline validator](contracts/check.py).
- [Example catalog](contracts/examples/catalog.json), [search input](contracts/examples/query16.json), [search output](contracts/examples/results16.json), [explanation](contracts/examples/answer17.json) and [abstention](contracts/examples/abstain.json).
- [18 example questions](research/fixtures/questions.jsonl) and [empty judgment template](research/fixtures/qrels.csv). The 144-question study is planned. It has not been run.
- The searchable handbook is a reading copy. After editing the source files, treat this Markdown tree and the linked contracts as authoritative.

## Example first implementation request

> Read AGENTS.md, PRD.md and build/TASKS.md. Start T01–T03. Scaffold the Option A mobile shell and typed fixture adapter. Show the version switch, search result and evidence sheet. Keep the fixture label visible. Test a delayed reply after a scope change. Report what ran and identify any missing native toolchains. Leave the remote model and later features out of this milestone.

## Document index

### Product and scope

- [Acceptance criteria](product/ACCEPTANCE_CRITERIA.md)
- [Feature register](product/FEATURES.md)
- [Release contract](product/MVP.md)
- [Project brief](product/PROJECT_BRIEF.md)
- [User stories and journeys](product/USER_STORIES.md)
- [Vision and positioning](product/VISION.md)

### Feature PRDs

- [Search and project context](product/briefs/01_SEARCH_PRD.md)
- [Answers and evidence](product/briefs/02_EVIDENCE_PRD.md)
- [Version comparison and recheck](product/briefs/03_COMPARE_PRD.md)
- [Error lookup and handoff](product/briefs/04_ERRORS_PRD.md)
- [Saved decisions and offline library](product/briefs/05_LIBRARY_PRD.md)
- [Retrieval Lab and catalog](product/briefs/06_LAB_PRD.md)
- [Upgrade Review](product/briefs/07_UPGRADE_REVIEW_PRD.md)
- [Investigations and learning](product/briefs/08_INVESTIGATIONS_PRD.md)
- [Offline packs and new catalogs](product/briefs/09_OFFLINE_PACKS_PRD.md)
- [Teams and editor access](product/briefs/10_TEAMS_PRD.md)

### Mobile experience

- [Motion and interaction budget](design/ANIMATIONS.md)
- [Component contracts](design/COMPONENTS.md)
- [Visual system](design/DESIGN_SYSTEM.md)
- [Client implementation](design/FRONTEND.md)
- [Screen and navigation specification](design/SCREENS.md)
- [Interaction design](design/UI_UX.md)

### Architecture and API

- [Architecture decision record](engineering/ADR.md)
- [HTTP interface](engineering/API_SPEC.md)
- [Architecture and trust boundaries](engineering/ARCHITECTURE.md)
- [Backend responsibilities](engineering/BACKEND.md)
- [Persistence and migrations](engineering/DATABASE.md)
- [Data model and identity](engineering/DATA_MODELS.md)
- [Error and recovery contract](engineering/ERROR_HANDLING.md)
- [Repository conventions](engineering/FOLDER_STRUCTURE.md)
- [System behaviour and invariants](engineering/SYSTEM_DESIGN.md)
- [Stack decision · Option A](engineering/TECH_STACK.md)

### Retrieval and answer generation

- [Self-built BM25](engine/BM25.md)
- [Citation verification](engine/CITATION_ENGINE.md)
- [Embedding lifecycle](engine/EMBEDDINGS.md)
- [Lua engine boundary](engine/LUA_ENGINE.md)
- [Model contract and prompts](engine/PROMPTS.md)
- [Evidence-grounded explanations](engine/RAG_PIPELINE.md)
- [Rank fusion and query routing](engine/RANK_FUSION.md)
- [Retrieval pipeline](engine/RETRIEVAL_ENGINE.md)
- [Exact semantic search](engine/VECTOR_SEARCH.md)
- [Version and freshness policy](engine/VERSIONING.md)

### Evaluation

- [Benchmark protocol](research/BENCHMARKS.md)
- [Building the judged set](research/DATASET.md)
- [Release scorecard](research/EVALUATION.md)
- [Experiments and reporting](research/EXPERIMENTS.md)

### Quality, operations and safety

- [Continuous integration and delivery](operations/CI_CD.md)
- [Deployment and rollback](operations/DEPLOYMENT.md)
- [Configuration reference](operations/ENVIRONMENT.md)
- [Performance budgets](operations/PERFORMANCE.md)
- [Data handling specification](operations/PRIVACY.md)
- [Threat model and release controls](operations/SECURITY.md)
- [Local setup and first run](operations/SETUP.md)
- [Source register and release checklist](operations/SOURCES_AND_LICENSES.md)
- [Verification plan](operations/TESTING.md)

### Implementation

- [Implementation conventions](build/CODING_STANDARDS.md)
- [Implementation sequence](build/IMPLEMENTATION_PLAN.md)
- [Build backlog](build/TASKS.md)

### Example handoff

- [Review note · MERGE with RETURNING](contracts/examples/HANDOFF.md)
