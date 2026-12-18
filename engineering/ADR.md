# Architecture decision record

| Record | Status | Decision and rationale | Revisit when |
| --- | --- | --- | --- |
| 001 | Selected | Tauri 2 and React enable web-style mobile design and a shared Rust boundary | Physical-device IME, accessibility or frame tests fail after remediation |
| 002 | Selected | Embed first-party Lua inside Rust so experimentation does not change deployment topology | Bridge overhead consumes more than 15% of measured retrieval time |
| 003 | Proposed | Keep all retrieval and model weights on server in R1 to constrain phone costs | Offline demand is frequent and a signed chapter pack is affordable |
| 004 | Proposed | Isolate both lexical and vector artifacts per snapshot before candidate selection | A larger catalog demands a sharded layout that passes identical isolation tests |
| 005 | Proposed | Exact vector scans and single-writer SQLite metadata keep operations simple | Warm p95 misses budget after profiling or writer contention is observed |
| 006 | Proposed | Decide changes only from comparable evidence and reviewed predicates | A separately evaluated classifier meets false-change gates |
| 007 | Proposed | Local anonymous saves avoid early identity and sync complexity | Team research establishes recurring shared work |
| 008 | Proposed | Model generation is a separate optional request | Evaluation demonstrates clear benefit and acceptable delay |

Record changes with date, evidence, affected tests, migration and rollback. A revised choice must preserve the version and privacy invariants or initiate an explicit product review.
