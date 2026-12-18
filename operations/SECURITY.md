# Threat model and release controls

The client can hold sensitive project decisions. The public service processes queries. The operator tool controls trusted corpus publication. Keep these roles separate and deny unneeded capabilities by default.

| Risk | Prevention | Regression check |
| --- | --- | --- |
| Untrusted HTML or generated text | Render plain text or sanitised minimal Markdown, disallow raw HTML and executable links | Synthetic content displays as inert text |
| Privileged WebView access | Bundle frontend locally, restrict Tauri capabilities and CSP, deny arbitrary navigation, shell, file and SQL commands | Unapproved origin and command are refused |
| Wrong-version evidence | Immutable handle before lookup and after Lua, no global fallback | Put a high-scoring distractor in the other snapshot |
| Instructions embedded in manuals | Separate evidence fields, no model tools, validated structured output | Instruction-like prose cannot alter scope or grant actions |
| Sensitive log exposure | Local code extraction, no request bodies in traces, disable proxy body capture | Canary absent from logs, crash reports and export |
| Bad corpus or model update | Approved origin, pinned hashes, validated staging, signed distribution for future packs | Reject changed artifact and retain last valid version |
| Resource exhaustion | Limit bytes, concurrency, context, CPU and provider time | Saturation yields bounded failure with no memory growth |
| Operator endpoint exposure | Separate private listener, authenticated operator and registered job IDs | Public route absent. Anonymous private request denied |

## Trust rules

Pass named Rust commands a narrow DTO. Revalidate all inputs inside Rust. Allow networking only to the configured service. Construct manual links from a verified manifest and open externally after an explicit action. Never put provider credentials or a shared operator token in a client build. Use HTTPS for remote traffic. Limit development exceptions to local debug builds.

No provider may execute code or SQL. An allowlisted CLI imports documentation independently of user requests. Bound redirects, response sizes, decompression and recursion. Store secrets in the deployment secret manager and rotate through a documented operator process. Keep source and model notices with distributable artifacts.

## References

[Tauri capabilities](https://v2.tauri.app/security/capabilities/) · [Tauri CSP](https://v2.tauri.app/security/csp/) · [OWASP logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) · [OWASP prompt injection guidance](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html).
