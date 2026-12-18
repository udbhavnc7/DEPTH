-- Pure Lua 5.4 self-built BM25 scoring over bounded posting batches (policies/lua/bm25.lua)
local M = {}

function M.score_term_postings(postings, n_docs, df, doc_lengths, mean_length, k1, b)
  assert(math.type(n_docs) == "integer" and n_docs > 0, "n_docs must be positive integer")
  assert(math.type(df) == "integer" and df > 0 and df <= n_docs, "invalid df")
  assert(type(mean_length) == "number" and mean_length > 0, "mean_length must be > 0")
  assert(type(k1) == "number" and k1 >= 0, "invalid k1")
  assert(type(b) == "number" and b >= 0 and b <= 1, "invalid b")

  local idf = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
  local out = {}
  local count = #postings
  for i = 1, count do
    local p = postings[i]
    local ord = p.doc_ord
    local tf = p.tf
    local doc_len = doc_lengths[ord]
    assert(math.type(ord) == "integer" and ord >= 1, "one-based doc_ord required")
    assert(math.type(tf) == "integer" and tf > 0, "positive tf required")
    assert(math.type(doc_len) == "integer" and tf <= doc_len, "tf exceeds doc_len")

    local norm = k1 * (1.0 - b + b * (doc_len / mean_length))
    local contrib = idf * tf * (k1 + 1.0) / (tf + norm)
    assert(contrib == contrib and contrib >= 0 and contrib < math.huge, "non-finite bm25")
    out[i] = { doc_ord = ord, score = contrib }
  end
  return out
end

return M
