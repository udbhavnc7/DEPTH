# Citation verification

## Structural checks

- Re-resolve each ID through the pinned snapshot. Reject missing IDs, duplicates within a claim, cross-version references and hashes differing from the evidence pack.
- Require a nonempty UTF-8 excerpt whose half-open byte range is in bounds and matches canonical content. Reject an invalid code point boundary. The full-chunk digest and selected byte range are different fields.
- Build links from the original manifest. Verify HTTPS, exact host www.postgresql.org, correct release path, known page and optional existing anchor. Reject userinfo, unexpected ports or non-canonical paths.
- Ensure the renderer shows the same excerpt the validator inspected. A missing anchor must never silently open an unrelated section.

## Support checks

Match any literal technical tokens, numbers, units and qualifiers in claims to cited passages. Use reviewed positive and negative predicates for confident support verdicts. These screens cannot infer absence from a low score. For ambiguous prose prefer quoted evidence with the section context. Review a stratified sample for entailment independent of URL correctness.

## Saved and remote resolution

A live support link can change as upstream documentation is edited. Preserve the captured text, URL, snapshot ID, digest and date. Saved references resolve locally. A current online link is explicitly labelled as the upstream manual. When a scheduled link audit fails, quarantine the failing online citation from new claims and retain historical content as captured.

## Review decision

If a claim has one valid and one invalid reference, reject the full explanation and keep search results. A failed citation audit is a release blocker for that snapshot. Keep a failure record with public chunk ID, reason and model revision. Do not retain production question text.
