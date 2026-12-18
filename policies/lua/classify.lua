-- Pure Lua 5.4 query classification hint (policies/lua/classify.lua)
local M = {}

-- Returns "identifier", "concept", or "mixed"
function M.classify(features)
  assert(type(features) == "table", "features must be table")
  local has_ident = features.has_underscore or features.has_dot or features.has_flag or features.has_sqlstate
  local word_count = features.word_count or 0
  assert(math.type(word_count) == "integer" and word_count >= 0)

  if has_ident and word_count <= 3 then
    return "identifier"
  elseif has_ident then
    return "mixed"
  else
    return "concept"
  end
end

return M
