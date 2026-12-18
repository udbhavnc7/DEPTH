# Experiments and reporting

## Hypotheses

1. Preserved identifiers improve exact-name queries over naive punctuation splitting. Compare both tokenizers on the identical lexical setup.
2. Fusion increases paraphrase recall while risking exact-name ranking loss. Report changes per category and inspect the largest regressions.
3. A reviewed two-source predicate reduces incorrect capability-change labels compared with a similarity-only rule. Include missing and contradictory evidence as hard negatives.
4. Users reach a correct, citable answer faster with passages first. Compare passage-first with explanation-first prototypes, alternating order and controlling question difficulty.

## Run template

| Field | Fill at run time |
| --- | --- |
| Scope | Corpus manifest, split digest, run ID, date |
| Environment | Host, CPU, memory, OS, thread count, runtime and build |
| Revisions | Index, rules, encoder, prompt, generator, quantisation |
| Quality | Recall, reciprocal rank, NDCG, category breakdown and intervals |
| Trust | Leaked hits, broken links, unsupported claims and false abstentions |
| Cost | Build time, peak memory, index bytes, query p50/p95 and provider use |
| Failures | Question ID, expected evidence, observed ranks, likely cause |
| Decision | Adopt, reject or leave inconclusive, with owner and follow-up |

A published report includes baselines, failed experiments and all configuration changes. If a held-out error informs a fix, mark that set consumed for further model selection. Keep a fresh blind set for the next claim.
