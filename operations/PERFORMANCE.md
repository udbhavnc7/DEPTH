# Performance budgets

Targets describe release builds on an agreed device matrix. Proposed minimum test set is a 4 GB Android handset and an iPhone SE (third generation) with supported OS releases. Record actual device, OS, WebView build, battery state and test setup. Freeze lowest supported OS versions only after M0 testing.

| Metric | Budget | Measurement |
| --- | --- | --- |
| Delivered size | Under 20 MB each | Per-device store estimate, Android split and iOS app thinning, separately from installed bytes |
| Cold start | p95 under 1.5 s | At least 30 process launches to editable search field, no model dependency |
| Idle memory | Under 120 MB | After 60 seconds of idle time. Include attributable WebView processes and report platform method |
| Saved search | p95 under 100 ms | Local filter against 1,000 fixture decisions |
| Scroll | 60 fps target on 60 Hz | Observe dropped frames and long tasks during 30 seconds of scrolling |
| Retrieval | Warm server p95 under 500 ms | Frozen corpus, declared hardware and concurrency, excludes generation and mobile network |
| Explanation | 12 s hard deadline | Measure completion and fallback separately, keep sources usable |

## Budget response

Separate model time from network, rendering and retrieval. Report percentiles for successful calls and timeout rate for all calls. Protect accessibility and evidence rendering. Remove continuous shaders and bundled fonts before weakening product functionality. Defer rare routes and trim dependency imports. Never substitute a marketing minimum binary size for the shipped app's measurements.
