-- Pure Lua 5.4 token normalization rules (policies/lua/tokens.lua)
local M = {}

function M.is_opaque_code(tok)
  if type(tok) ~= "string" then return false end
  return #tok == 5 and tok:match("^[0-9A-Za-z]+$") ~= nil and tok:match("%d") ~= nil
end

function M.normalize_token(tok)
  assert(type(tok) == "string", "token must be string")
  return string.lower(tok)
end

return M
