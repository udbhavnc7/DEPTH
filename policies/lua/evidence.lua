-- Pure Lua 5.4 evidence pack selector (policies/lua/evidence.lua)
local M = {}

-- Accepts ordered candidate rows { { chunk_id = "...", tokens = 120 }, ... }, max_chunks, max_tokens
function M.select_pack(candidates, max_chunks, max_tokens)
  assert(type(candidates) == "table", "candidates must be table")
  assert(math.type(max_chunks) == "integer" and max_chunks >= 1 and max_chunks <= 5)
  assert(math.type(max_tokens) == "integer" and max_tokens >= 1)

  local selected = {}
  local seen = {}
  local used_tokens = 0

  for i = 1, #candidates do
    local c = candidates[i]
    local cid = c.chunk_id
    local tok = c.tokens
    assert(type(cid) == "string" and math.type(tok) == "integer" and tok > 0)
    if not seen[cid] then
      if #selected >= max_chunks then
        break
      end
      if #selected == 0 or (used_tokens + tok <= max_tokens) then
        seen[cid] = true
        used_tokens = used_tokens + tok
        selected[#selected + 1] = cid
      end
    end
  end

  return selected
end

return M
