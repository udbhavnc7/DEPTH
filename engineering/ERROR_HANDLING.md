# Error and recovery contract

Errors carry a random request ID, a stable machine code, safe message and retryable flag. Never echo user text. UI localises by code. A successful zero-hit query, conflict in passages or unsupported inference uses a 200 response with a typed outcome.

| HTTP | Code | User recovery |
| --- | --- | --- |
| 400 | invalid_input | Edit the text or choose a valid mode |
| 401 / 403 | unauthorized / forbidden | Operator access only, no credential prompts on phone |
| 409 | scope_conflict | Resolve release mismatch without resending automatically |
| 410 | snapshot_retired | Refresh catalog and explicitly choose a replacement |
| 413 | too_large | Shorten the question locally |
| 422 | scope_required / unknown_release | Ask for a supported scope, never default silently |
| 429 | rate_limited | Show Retry-After, no automatic POST retries |
| 500 | internal | Keep saved data, show reference and offer retry |
| 503 | unavailable | Keep local results and route to Library |

## Non-HTTP conditions

A timeout cancels the active request generation and discards its subsequent replies. If an explanation fails after search, preserve those results. If direct lookup yields no condition, distinguish unknown code from service failure. If storage is full, roll back the complete save, keep the draft in memory and show storage controls.

During compare, failure state is per side. During export, user cancellation is neutral. On corrupted local storage stop writes, preserve the old file in the app-private area, offer a safe read-only export if possible and require confirmation for reset.
