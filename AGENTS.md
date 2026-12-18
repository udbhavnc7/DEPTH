# Instructions for implementation agents

This directory initially contains specifications and validation tools. Do not assume a mobile project, running service, working models or passing product benchmarks exist.

## Start here

Read [PRD](PRD.md), [MVP](product/MVP.md), [architecture](engineering/ARCHITECTURE.md), [tasks](build/TASKS.md) and [coding conventions](build/CODING_STANDARDS.md). Work on the user-selected task, or the first unblocked item when asked to start implementation. Keep the rest of the backlog out of the change.

## Non-negotiable product invariants

- Scope both retrieval paths before selecting candidates. Revalidate IDs and source bytes after every ranking or generation step.
- Keep raw error pastes on the device. Never put private notes, history or project names in a server request, log or public handoff.
- Never execute SQL, commands or code from a question, source, script upload or generated result.
- Restrict Lua to trusted packaged modules. Rust owns network, storage, eligibility and final validation.
- Preserve anonymous use and offline saved evidence. Represent model and network failures explicitly.
- Keep measured results separate from fixture values. Never change held-out labels to make a run pass.

## Workflow

Use the feature register and acceptance matrix together. Inspect existing changes before editing. Update contracts and tests in the same change. Run the available checks and state any missing physical-device, model or signing prerequisites. The planning checker validates fixtures only. Follow the repository owner's current instructions for external publication.
