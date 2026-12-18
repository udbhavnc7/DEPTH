-- Pure Lua 5.4 comparison suggestion policy (policies/lua/review.lua)
local M = {}

-- Given reviewed predicates on source (left) and target (right), returns suggested comparison label.
-- Subject to independent Rust verification.
function M.suggest_label(left, right)
  if left == nil or right == nil then
    return "insufficient_evidence"
  end
  if left.predicate ~= nil and right.predicate ~= nil and left.predicate == right.predicate then
    if (left.value == "supported" and right.value == "unsupported")
       or (left.value == "unsupported" and right.value == "supported") then
      return "capability_changed"
    elseif left.value == right.value then
      if left.excerpt == right.excerpt then
        return "equivalent_evidence"
      else
        return "wording_changed"
      end
    end
  end
  return "needs_review"
end

return M
