# Client implementation

Use React, TypeScript strict mode, Vite static output, Tailwind and the Tauri shell. Konsta supplies selected mobile patterns. Use one sheet primitive. Use TanStack Query for the public catalog and temporary request lifecycles, Zustand for transient UI preferences and Rust commands for SQLite writes. Avoid duplicating server truth in a second state store.

## Request identity

Build a local tuple of profile ID, scope generation, product, major, snapshot, mode, question fingerprint and side. The fingerprint is short-lived and never logged. A scope change cancels requests, increments generation and clears affected temporary state. Before rendering, match both the original tuple and returned scope. Never use previous data across scope changes.

## Data flow

1. Load preferences and allowed local records. The library never blocks on network.
2. Refresh the catalog when online. Treat internal profile labels as local. Preview conflicts before submit.
3. Send explicit POST commands via restricted Rust networking. Render matches first. Request an explanation separately only after user action. Replace its hit list and claims together so references always match.
4. Use transient mutation state for user text, do not hydrate or persist response caches and disable automatic retry for POST. Evict on scope change, private-session exit and app lock.
5. Save only on explicit action. Show success after SQLite commit. Local filename and format choices go through platform export controls.

## Native integration proof

Before building the full UI, test text selection, long-press copy, one-hand keyboard entry, top and bottom safe areas, IME composition, link navigation, screen readers, offline restart, process death and back gesture on a physical iPhone and Android phone. If a plugin is unavailable on one platform, retain Copy and use a minimal Swift or Kotlin adapter for Share. No remote site runs inside a privileged view.
