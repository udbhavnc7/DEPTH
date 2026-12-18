# Lua engine boundary

Use a server-side Lua 5.4 runtime embedded in Rust through mlua. Ship application-owned policies as reviewed build assets. No remote scripts, pasted Lua, uploaded modules or document-provided functions are accepted. The client has no general-purpose script evaluator.

| Module | Inputs | Output |
| --- | --- | --- |
| tokens.lua | Host-normalised text and UTF-8 spans | Literal and split token rules |
| classify.lua | Validated token features | Identifier, concept or mixed intent hint |
| bm25.lua | Batch of postings and snapshot statistics | Finite score contributions per eligible ordinal |
| fuse.lua | Distinct ordered IDs and configuration | Ordered IDs and contribution trace |
| evidence.lua | Bounded hit metadata and context budget | Proposed subset of permitted IDs |
| review.lua | Two matched, reviewed predicates | Suggested evidence label subject to Rust checks |

## Host responsibilities

Rust provides Unicode normalisation and safe span conversion, enforces scope and computes vector results. Batch one call per ranking stage or bounded posting batch. Avoid a cross-language call per token occurrence. Validate input types, table lengths, finite numbers, positive ranks, deterministic order and subset membership on return. A policy cannot fabricate IDs, sources or release metadata.

Create a restricted environment with only required pure operations. Remove filesystem, OS, network, debug, dynamic loaders, process access, package search paths and nondeterministic APIs. Define memory and instruction limits, a wall-clock cancellation path and an isolated worker pool. Hooks alone cannot interrupt an arbitrary blocking host function. Do not expose one. Reset state between queries.

## Example arithmetic policy

~~~lua
local function contribution(rank, k)
  if rank == nil then return 0 end
  assert(math.type(rank) == "integer" and rank > 0)
  assert(math.type(k) == "integer" and k > 0)
  return 1 / (k + rank)
end
return contribution
~~~

A timeout or invalid candidate set fails that ranking step closed. Fall back only to an already scoped, valid lexical list if available. If the lexical scorer itself failed, use the documented dense-only limits or return unavailable. Never silently substitute untested weights. Record the policy digest in every benchmark.
