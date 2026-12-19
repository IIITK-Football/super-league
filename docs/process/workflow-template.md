# Backlog and handoff template

Copy this file into an opt-in repository. Link it from the startup instructions
used by your agents and contributors. Fill in your own backlog location, test
commands, approval roles, and release process. Keep the repository’s actual
status commands and gates authoritative.

At session start, read the current checkpoint and verify the active item and
phase against the backlog. If they disagree, record the discrepancy and use the
backlog for status. Read-only questions and investigations need no new item.

## Phase

- ID and outcome —
- Items, in order —
- Dependencies and unresolved decisions —
- Base revision —
- Phase closure evidence and date —

## Item

- ID, phase, owner and status —
- Outcome and scope —
- Dependencies —
- Acceptance checks — number each check and identify its automated test or manual verifier.

## Verification and attestation

- Revision and environment —
- Automated checks — record the command and result.
- Real-app walkthrough, where applicable — record served revision, actor, action,
  observed result and stored result for writes.
- Cross-cutting checks — record results or a reason a check does not apply.
- Manual attestation — record the check ID, owner, date and evidence. Leave it
  pending until the owner attests. The agent may collect evidence.
- Risks, follow-ups and rollback —

## Current checkpoint

- Active phase and item —
- Last verified revision and environment —
- Completed work and evidence —
- Work in flight, failing or unrun checks, and local environment state —
- Outstanding owner action —
- Exact next action —

Keep item done, phase closed, staging verified and production released as
separate milestones. For each applicable milestone, record its status,
revision, date and evidence. A passing test is evidence for the tested
revision. A release record requires evidence from the released environment.
