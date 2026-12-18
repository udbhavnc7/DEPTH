# Rank fusion and query routing

Use one-based ranks. The reciprocal rank fusion contribution from a candidate present at rank r is 1 / (k + r). A missing rank contributes zero. Sum contributions across retrieval lists. Deduplicate IDs in each list before ranking. Use descending total then ascending chunk ID. See the [RRF reference](https://www.elastic.co/docs/reference/elasticsearch/rest-apis/reciprocal-rank-fusion).

## Worked example with k = 60

| ID | Lexical rank | Dense rank | Total | Final rank |
| --- | --- | --- | --- | --- |
| A | 1 | 3 | 0.03226646 | 2 |
| B | 2 | 1 | 0.03252247 | 1 |
| C | absent | 2 | 0.01612903 | 3 |

Keep full precision until display. The winning result is B, despite A having the best lexical match. This is why the test suite reports identifier performance separately. If dense retrieval is unavailable, display the surviving ranking and the fallback label, without pretending a second method contributed.

## Development experiments

Use equal weights initially. Evaluate k in 10, 30, 60 and candidate depths 20 and 50 using only development judgments. Record candidate lists, per-list score contributions, missing ranks and latency. Never use the holdout to retune.

Test a lexical-first route for exact flags, SQLSTATE and quoted identifiers. Compare a semantic-first route for natural questions. Preserve direct error lookup as a separately reported task. Allow a top-10 cross-encoder trial only with a fixed revision and timeout. If routing or reranking fails to improve quality under the agreed latency budget, leave it disabled.
