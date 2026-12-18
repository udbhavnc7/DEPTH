# DEPTH | Product requirements

Edition 1.0 · 18 December 2026 · Option A selected · Product proposal for Android and iOS

## 01 / A decision you can revisit

“Will this work on the version my project actually uses?” DEPTH keeps the relevant manual passage beside the answer so the decision can be checked again during an upgrade.

### The first customer

A developer maintains a production service on PostgreSQL 16 and tests a migration on 17. A teammate posts a SQL snippet. The developer needs to tell whether it will work, show the reason in a code review and remember to revisit the decision after the upgrade.

### What makes someone come back

Save a decision once. When the target version changes, reopen the same question against the new manual. Keep the original answer, compare the evidence and mark what still needs human review.

### Product boundary

The first release covers the English PostgreSQL 16 and 17 manuals. It works without an account. It never connects to a customer's database, executes SQL or certifies that an application is safe to upgrade.

## 02 / From a question to proof

The home screen opens ready to search. The current project and manual version stay visible above the keyboard. A new user can choose a version without creating a project.

### Get to the passage first

Accept exact identifiers, ordinary questions and individual SQLSTATE codes. Return ranked passages before offering an optional explanation. A user who only needs the manual should never have to wait for a language model.

### Make the answer inspectable

Every factual sentence in an explanation links to evidence in the selected snapshot. Tapping the reference opens the highlighted passage with its heading, release and original link. Closing it restores the same scroll position.

### Handle uncertainty honestly

Ask for a version when it is missing. If a question conflicts with the selected release, resolve that conflict first. If evidence is missing or contradictory, show the limitation and offer a narrower query. A failed generator still leaves useful results on screen.

## 03 / Compare two releases

A reviewer sees a proposed change that uses MERGE with RETURNING. They select the production profile, ask whether the clause works and tap Compare with 17.

### Two searches, two sources

Run each search against its own version before selecting results. In portrait, stack the two verdicts. In landscape, align them in columns. Keep the version attached to every passage and copied excerpt.

### Make the difference concrete

The PostgreSQL 16 manual explicitly excludes the clause. The PostgreSQL 17 manual includes it. Show the change as a capability difference. An absent search result alone cannot establish that a feature is unsupported.

### Preserve the working context

Comparing with 17 leaves the active 16 profile unchanged. Saving captures both snapshots. If one side fails, retain the other and offer a retry for the failed side. Suppress the difference verdict until both sides have evidence.

## 04 / Turn an error into a useful note

Someone shares a database error in a team chat. The recipient needs the meaning of the code, a safe next question and something useful to send back.

### Inspect a paste locally

The error tool recognises a five-character code and offers a code-only lookup. It previews exactly what will leave the phone. Raw pasted logs stay out of history, telemetry, model prompts and exports.

### Separate definition from diagnosis

For SQLSTATE 23505, show the documented condition unique_violation. Ask which uniqueness constraint was involved. The code alone cannot establish the exact data, query or application bug that caused the error.

### Save the reasoning

Add a private note and collect related results in an incident folder. Preview a Markdown handoff containing the public finding, version and source links. Exclude notes, project names and pasted input by default. Sharing always requires a user action.

## 05 / Keep evidence available offline

A saved decision contains a curated question, finding, excerpt, source URL, release, capture date and snapshot identity. It is a record of what was known when the decision was made.

### Find it again

Filter saved items by project, version, collection or review state. Search saved titles and excerpts locally. Opening an item in airplane mode shows its evidence and capture date without attempting generation.

### Keep revisions separate

A refreshed manual never silently replaces a saved excerpt. Display a newer-snapshot indicator when the catalog changes. Rechecking creates a linked revision. Deleting an item removes its local copy and dependent private notes.

### Explain local storage

Users can see storage usage, remove temporary data or erase the entire local library. Clearing recent searches leaves saved evidence intact. Explain that device loss or an uninstall can remove local work. Account sync is outside the first release.

## 06 / Review an upgrade

Upgrade Review turns a collection of saved questions into a focused reading list. A developer selects a target release, previews the questions that would be submitted and chooses which ones to check.

### Run a bounded review

Pin the target snapshot and process up to ten selected questions per run. Each row completes independently. Users can cancel, resume or retry failed rows. Nothing is uploaded until the user confirms the selection.

### Show what needs attention

Distinguish a documented capability change from edited wording, equivalent evidence and insufficient evidence. A matching paragraph cannot prove the entire project is compatible. Each row keeps links to the old and new passages.

### Close the loop

A reviewer can mark a row reviewed, leave it open or add a private follow-up. Export a checklist with unresolved questions visible. Updating a project's active release is a separate action that requires confirmation.

## 07 / What ships and what waits

Ship one reliable workflow at a time. The milestone names below describe product scope. They do not imply that any implementation has shipped.

### M0 · Working foundation

Prove the two-version question on physical Android and iOS devices. Validate text selection, keyboard behaviour, screen reader order, startup cost and a real source link. Prove that delayed responses cannot enter a different project.

### R1 · Personal developer reference

Release search, project profiles, cited explanations, source reading, comparison, code-only error lookup, a compact Retrieval Lab, saved evidence, local notes, collections, Markdown handoffs and single-item rechecks. Keep history opt-in.

### R2 · Upgrade workspace

Add batch Upgrade Review, a change inbox, annotated checklists, guided investigation threads, local study cards and optional offline keyword packs. Expand to another technology only after the first benchmark and source review pass.

### R3 · Shared tools

Explore team collections, a read-only editor companion, repository version hints and multi-product profiles. Require a separate privacy and permissions review before connecting an account or repository.

## 08 / How we decide to ship

Use a version-specific benchmark and observed mobile tasks. All numbers here are proposed acceptance targets. No performance or quality results have been measured yet.

### Trust gates

Require zero wrong-version hits in strict tests and resolvable citations for every displayed reference. Check factual support separately. Block release for a fabricated configuration default, unsupported negative verdict or leaked paste in the release suite.

### Experience gates

Aim for at least eight of ten pilot participants to find the right passage, compare versions and save proof without coaching. Measure a device-specific download below 20 MB, cold start below 1.5 seconds and warm server retrieval below 500 ms at p95 on the declared test setup.

### Delivery choices

Use Tauri 2, React, TypeScript, Vite and Tailwind for the phone. Run an Axum service in Rust, embed Lua for ranking rules and use FastEmbed on the server. Start with SQLite and exact vector search. Keep explanations optional and source lookup independent.

### Evidence behind the examples

PostgreSQL manuals for releases 16 and 17, MERGE and Appendix A. See the linked manual pages below. The complete requirements, test cases, contracts and build order are in the companion Markdown repository.

- [PostgreSQL 16 · MERGE](https://www.postgresql.org/docs/16/sql-merge.html)
- [PostgreSQL 17 · MERGE](https://www.postgresql.org/docs/17/sql-merge.html)
- [PostgreSQL 16 · Error codes](https://www.postgresql.org/docs/16/errcodes-appendix.html)
- [PostgreSQL 17 · Error codes](https://www.postgresql.org/docs/17/errcodes-appendix.html)
