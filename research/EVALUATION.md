# Release scorecard

All thresholds are initial decisions to calibrate on development data and freeze before evaluating held-out queries. Report numerator, denominator, method, confidence limits and known blind spots. Empty eligible sets are marked unavailable.

| Gate | Proposed rule | Failure response |
| --- | --- | --- |
| Isolation | Zero leaked candidates across both retrieval paths, fusion, answers and exports | Quarantine snapshot or block release |
| Citation resolution | 100% of displayed IDs and links resolve to the intended section in the test snapshot | Block affected output |
| Semantic grounding | At least 95% of audited factual claims fully supported and zero fabricated defaults or critical unsupported negatives | Restrict to excerpts and investigate |
| Abstention | At least 90% appropriate refusal or clarification on unanswerables, report answerable coverage alongside | Revisit evidence policy on development only |
| Hybrid value | Compare NDCG@10, Recall@5/10 and MRR against strongest single baseline | Use simplest acceptable default and publish trade-offs |
| Mobile tasks | At least 8 of 10 representative testers independently finish the core flow | Repair the problem screen and rerun |
| Privacy | Zero synthetic secret markers outside the inspector | Stop distribution and fix leak |
| Performance | Meet the documented baseline or record a revised target and explicit decision | Profile before promising performance |

## Human audit

Group all factual claims by query. Mark fully supported, partly supported, unsupported or contradicted. Count full support only in the numerator. Check exact reference resolution and judge positive and negative answers independently. Separately report the fraction of answerable questions that received a correct, useful answer. A system that abstains on every question must fail usefulness review.

## Pilot task script

Ask participants to find out whether a proposed MERGE clause works on production 16, prove it in 17, save both and reopen them with the network disabled. Ask a second question about 23505 from a synthetic message. Avoid coaching. Observe mistaken scope, incorrect quote, time to evidence, missed action and ease of recovery. Collect no real logs. Use opt-in observation instead of silent event tracking.
