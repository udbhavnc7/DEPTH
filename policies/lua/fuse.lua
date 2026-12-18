-- Pure Lua 5.4 Reciprocal Rank Fusion (policies/lua/fuse.lua)
local M = {}

function M.contribution(rank, k)
  if rank == nil then
    return 0.0
  end
  assert(math.type(rank) == "integer" and rank > 0, "rank must be positive integer")
  assert(math.type(k) == "integer" and k > 0, "k must be positive integer")
  return 1.0 / (k + rank)
end

-- Accepts { k = 60, lexical = { "id1", ... }, dense = { "id2", ... } }
-- Returns ordered list of { chunk_id, lexical_rank, dense_rank, lexical_part, dense_part, total }
function M.fuse(input)
  assert(type(input) == "table", "input must be table")
  local k = input.k
  assert(math.type(k) == "integer" and k > 0, "k must be positive integer")

  local by_id = {}
  local ids = {}

  local function ingest_list(list, field)
    if list == nil then return end
    local seen = {}
    for rank = 1, #list do
      local cid = list[rank]
      assert(type(cid) == "string" and #cid > 0, "chunk_id must be non-empty string")
      if not seen[cid] then
        seen[cid] = true
        if by_id[cid] == nil then
          by_id[cid] = {
            chunk_id = cid,
            lexical_rank = nil,
            dense_rank = nil,
          }
          ids[#ids + 1] = cid
        end
        by_id[cid][field] = rank
      end
    end
  end

  ingest_list(input.lexical, "lexical_rank")
  ingest_list(input.dense, "dense_rank")

  local rows = {}
  for i = 1, #ids do
    local entry = by_id[ids[i]]
    local lex_part = M.contribution(entry.lexical_rank, k)
    local dense_part = M.contribution(entry.dense_rank, k)
    local total = lex_part + dense_part
    rows[i] = {
      chunk_id = entry.chunk_id,
      lexical_rank = entry.lexical_rank,
      dense_rank = entry.dense_rank,
      lexical_part = lex_part,
      dense_part = dense_part,
      total = total,
    }
  end

  table.sort(rows, function(a, b)
    if a.total ~= b.total then
      return a.total > b.total
    end
    return a.chunk_id < b.chunk_id
  end)

  return rows
end

return M
