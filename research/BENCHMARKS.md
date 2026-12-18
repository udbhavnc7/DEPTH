# Benchmark protocol

## Locked inputs

Store snapshot digests, tokenizer and policy revisions, index revision, model and prompt hashes, hardware, thread count, cache regime, query order, pooling procedure and seed. Use the same candidate limits, relevance labels, top-K and context budgets for controlled comparisons. Exclude direct SQLSTATE table lookup from general retrieval scores and report it as a separate task.

| Run | Configuration | Question |
| --- | --- | --- |
| B0 | Self-built BM25 | How strong is term matching? |
| B1 | Exact dense retrieval | Which paraphrases benefit? |
| E1 | BM25 and dense with RRF | Does fusion beat the stronger single method? |
| E2 | E1 and a fixed cross-encoder | Is extra inference worth the gain? |
| E3 | Query-dependent routing | Can easy questions avoid expensive work? |
| G0 | Fixed generator with gold evidence | How often does generation fail even with ideal passages? |
| G1 | Same generator with system evidence | How much loss comes from retrieval? |

## Calculations

Treat grades 2 and 3 as relevant for Recall and MRR. Recall@K is the fraction of judged relevant chunks retrieved in the first K. MRR averages the reciprocal rank of the first relevant hit, using zero for misses. NDCG@10 divides the sum of (2^grade - 1) / log2(rank + 1) by its ideal ordering. Use one-based ranks. Report macro averages by family and overall. Never score a query with no relevant judgment as an ordinary zero-recall query.

For multi-part cases also report all-required-groups coverage. Count any wrong-release hit at any candidate stage as a failed strict query and report totals by stage. Unanswerables have separate abstention and false-assertion rates. Report clarification separately. Missing queries count as failures.

## Procedure

Start with a discarded warm-up, then at least five randomised passes of scored queries. Record cold start separately. Use p50 and p95 per stage plus end-to-end device time. Bootstrap paired differences over topic groups with 2,000 seeded draws for a 95% interval. Release the complete per-category table, failure samples and sensitivity to unjudged results. An interval crossing zero is inconclusive. Do not advertise hybrid superiority from an isolated improvement.
