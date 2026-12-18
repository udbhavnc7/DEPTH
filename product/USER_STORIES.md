# User stories and journeys

Each story has a visible outcome. Tests use the corresponding identifier in [Acceptance criteria](ACCEPTANCE_CRITERIA.md).

## Search and project context

Mira reviews a query on her phone. Her project is pinned to 16, but the question mentions 17. She wants to try 17 without changing production.

- **F01** · When I am checking a pull request, I want to open a first search without signing in so I can check a fact during code review without an onboarding detour.
- **F02** · When I am checking a pull request, I want to keep production and staging distinct so the same query cannot accidentally follow me into the wrong environment.
- **F03** · When I am checking a pull request, I want to ask about a different release once so I can test an idea without changing the project.
- **F04** · When I am checking a pull request, I want to find an exact setting so I can use the exact spelling in a configuration review.
- **F05** · When I am checking a pull request, I want to find relevant text without the right keyword so I can look up an idea before I know its technical name.
- **F06** · When I am checking a pull request, I want to repeat an ordinary question so I can return to a line of investigation without retyping it.
- **F07** · When I am checking a pull request, I want to search without adding recent items so a one-off question stays out of my recent list.

## Answers and evidence

A student asks for a configuration value. The manual can explain documented defaults, but cannot reveal their server settings.

- **F08** · When I need proof for a claim, I want to check a source in context so I can read the original qualification before quoting an answer.
- **F09** · When I need proof for a claim, I want to understand a result so I can verify each part of the explanation independently.
- **F10** · When I need proof for a claim, I want to keep reading when generation fails so a provider outage does not interrupt my work.
- **F11** · When I need proof for a claim, I want to avoid an invented local value so I can distinguish what the manual documents from what is actually deployed.
- **F12** · When I need proof for a claim, I want to copy a sample without corruption so I can paste an example into a review without reformatting it.

## Version comparison and recheck

A maintainer on 16 wants to know whether a proposed 17 change affects a saved design decision.

- **F13** · When I am reviewing a migration, I want to check MERGE RETURNING across 16 and 17 so I can decide whether the same change works in both environments.
- **F14** · When I am reviewing a migration, I want to retry only the missing side so a temporary failure does not throw away the other result.
- **F15** · When I am reviewing a migration, I want to revisit an earlier finding so I can revisit a decision without losing the original rationale.

## Error lookup and handoff

A teammate pastes a multi-line message containing a unique constraint failure and private details.

- **F16** · When I receive an error report, I want to look up an error privately so I do not have to share a complete customer log.
- **F17** · When I receive an error report, I want to avoid picking the wrong error so I can isolate the condition I am investigating.
- **F18** · When I receive an error report, I want to understand a condition so I can ask a better follow-up question about its cause.
- **F19** · When I receive an error report, I want to send proof in code review so a teammate can verify my conclusion without receiving private notes.

## Saved decisions and offline library

A commuter wants to reopen the version decision with its proof in airplane mode and later add a private note.

- **F20** · When I organise saved findings, I want to preserve both sides of a comparison so I can reopen both sides of the decision later.
- **F21** · When I organise saved findings, I want to organise one decision twice so related projects can refer to the same saved finding.
- **F22** · When I organise saved findings, I want to capture local context so I can record why we made the choice without publishing the context.
- **F23** · When I organise saved findings, I want to find proof offline so I can continue a review without a data connection.
- **F24** · When I organise saved findings, I want to see that a snapshot changed so I know which past conclusions deserve a fresh look.
- **F25** · When I organise saved findings, I want to control storage so I can remove old information without losing unrelated work.

## Retrieval Lab and catalog

A developer wants to see why a keyword result beat a similar paragraph with different syntax.

- **F26** · When I audit a search result, I want to understand why a hit won so I can see when a keyword match outperforms a paraphrase.
- **F27** · When I audit a search result, I want to inspect available releases so I can tell whether a missing result might be a coverage gap.
- **F28** · When I audit a search result, I want to check research claims so I can reproduce the result under the same test conditions.

## Upgrade Review

A developer chooses a collection of decisions from release 16 and wants to prioritise checks for 17.

- **F29** · When I plan an upgrade, I want to select questions before a review so I control the information sent for review.
- **F30** · When I plan an upgrade, I want to find evidence changes so I can prioritise the decisions most likely to be affected.
- **F31** · When I plan an upgrade, I want to recover from interruption so a lost connection does not force me to start over.
- **F32** · When I plan an upgrade, I want to hand unresolved work to a teammate so the next reviewer can see what still needs work.
- **F33** · When I plan an upgrade, I want to see pending reviews so I can decide when to rerun a check.

## Investigations and learning

A learner wants to turn an incident into a short reference guide and check understanding later.

- **F34** · When I study a past investigation, I want to collect findings in order so I can reconstruct the original investigation.
- **F35** · When I study a past investigation, I want to control context in the next search so I can remove anything sensitive before sending it.
- **F36** · When I study a past investigation, I want to practise a documented fact so I can correct a remembered rule against its source.

## Offline packs and new catalogs

A developer with an unreliable connection wants local keyword search over one release and chapter.

- **F37** · When I work away from a connection, I want to keep a manual section locally so I can prepare for travel on a limited data plan.
- **F38** · When I work away from a connection, I want to search without connectivity so I can check an unfamiliar term even on a train.
- **F39** · When I work away from a connection, I want to use another technology so I can carry the same workflow to another stack.

## Teams and editor access

A lead wants a team reference with a stable source link while keeping private notes private.

- **F40** · When I collaborate on a project, I want to share reviewed public findings so my team can work from the same documented decision.
- **F41** · When I collaborate on a project, I want to look up the selected token so I can verify an identifier while staying in my editor.
- **F42** · When I collaborate on a project, I want to avoid manually typing versions so I can set up a profile without uploading a repository.
- **F43** · When I collaborate on a project, I want to set versions by technology so I can keep different dependencies at their actual releases.
