# Building the judged set

Use 144 questions as a planning target. This is a study design. Only the small [starter set](fixtures/questions.jsonl) is supplied. It is public development material and must not be included in a blind test.

| Family | Count | Example task |
| --- | --- | --- |
| Literal identifier | 24 | Locate a parameter or exact error code |
| Concept paraphrase | 24 | Find a connection limit from ordinary language |
| Troubleshooting | 24 | Identify a documented condition without assuming the cause |
| Cross-section | 24 | Combine a syntax restriction and an alternative from a second passage |
| Release traps | 24 | Same intent with different release-specific answers |
| Unanswerable or ambiguous | 24 | Unknown runtime state, missing release, unsupported tool |

## Sampling

Aim for 12 cases per major per family when applicable. For unscoped prompts balance the relevant underlying topics. Keep all paraphrases, paired releases and versions of one question in a single topic group. Assign 96 development and 48 sealed test questions with a fixed grouping seed before tuning. If group sizes prevent an exact split, record realised counts. Exclude operator canaries.

## Judgments

Pool the top ten candidates from each frozen baseline, add manually located relevant sources and shuffle without method labels. For each in-scope candidate assign 0 irrelevant, 1 related background, 2 partial answer or 3 direct answer. Mark wrong-scope hits as violations even if otherwise useful. For multi-part questions record required evidence groups.

Two reviewers independently judge each test pool and resolve disagreements with a recorded reason. Preserve initial labels and agreement rate. If only a single reviewer is available, disclose that limitation and treat the evaluation as exploratory. Record query ID, grouping key, split, snapshot digest, chunk ID, required group, relevance, expected outcome and rationale. The example [qrels template](fixtures/qrels.csv) has no fabricated judgments.

## Starter scope

The demo questions use the official [16](https://www.postgresql.org/docs/16/) and [17](https://www.postgresql.org/docs/17/) documentation. The MERGE and error-code examples use the manuals cited by the master PRD. Connection questions reference the [16](https://www.postgresql.org/docs/16/runtime-config-connection.html) and [17](https://www.postgresql.org/docs/17/runtime-config-connection.html) connection sections. Slugs are starting points for a human judge. They are not chunk-level ground truth.
