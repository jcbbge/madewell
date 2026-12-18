# Delivery rehearsal

For the supported record and verification path, use [phase preservation](../CONTINUITY.md) and [the active implementation](../src/delivery/flow.ts). The rehearsal below remains a separate reference.

Given one promoted WorkUnit, what can the next person make, what is missing, and which result does an independent review cover?

This is a **source-only draft**. It has no runner, registration, actor, command, MCP operation, credentials or storage writes. The release excludes this directory. Discovery keeps ownership of staging and selection. A session plan stays separate. Landing remains closed.

## Follow one piece of work

```text
                       current project snapshot
                                 │
                 promoted WorkUnit at revision N
                    ┌────────────┴────────────┐
              terms and decisions     required producer outputs
                    └────────────┬────────────┘
                        preparation + gaps
                                 │
                    proposed Delivery methods
         Ideation → Planning → Implementation → Verification
                         └─ independent checks ────┘
                                  │
                   compare the supplied evidence
```

The [optional cartridge](cartridge.json) uses the console’s existing loader. It describes each consumer's obligations. The four functions describe the default composition. A deliberately selected alternative may add or replace methods. The draft pins the order and method bodies. It cannot certify that an alternative satisfies the obligations.

1. **[Ideation](skills/ideation/SKILL.md)** grounds the approach in actual materials and practice. Respect the outcome and exclusions the person accepted.
2. **[Planning](skills/planning/SKILL.md)** fixes what the maker owes and separately prepares the acceptance assignment. Keep the consumer’s question attached to each dependency.
3. **[Implementation](skills/implementation/SKILL.md)** belongs to the assigned owner. Making and independent test preparation can overlap after the basis is fixed. Rumen carries the applicable rules, vocabulary and judgment into the work.
4. **[Verification](skills/verification/SKILL.md)** joins the independent evidence with the exact result under the current conditions. Passing evidence, a decision to accept and permission to affect a destination remain distinct.

## Read-only integration

Call `deliveryMethods()` from [prepare.ts](prepare.ts) before opening the snapshot. In the existing store's `read` callback use `prepareDelivery(reader, selected, recipe, observations)`. Pass the current revision **after** promotion. Re-read on every comparison. A saved digest is historical evidence only. See the [working example](proof/preparation.test.ts) and [software example](proof/software.test.ts).

- [Selection](selection.ts) checks the live V3 mapping and current choice, keeps revised terms, resolves linked decision successors, and exposes the exact required producer and reason. Stale or inconsistent records fail. No transcript, ruling notes or private sibling output enters this view.
- Preparation names missing owners, results, roles and explicit blockers. Each required edge has its own `need` tied to the project, selection, method order and producer revision. A consumer assessment addresses that exact need and carries the output and assessment digests. An unselected producer, absent assessment or insufficient result leaves a gap.
- With no such gap, `reviewBasis` binds a **provided** fixed brief digest, current conditions digest and verifier identity to the preparation. [The comparator](returns.ts) distinguishes missing, stale, conflicting, repair and matching evidence. A different project, selection, producer, method, output, brief or condition invalidates the old comparison. A maker cannot also be the named verifier.
- [The optional creator view](creator.ts) requires an explicit working-session ID and matching preparation digest. Without them it returns no orientation or rejects an invalid binding. Only the unit reference, preparation identity, method order, gap count and closed status are visible. It never chooses a pane or changes a checkbox.

**The limit is deliberate.** Source records and submitted observations come from a trusted caller. Digests can detect a changed input. They cannot authenticate people, prove completion or establish that a document answers the question. A future authority must supply scoped grants, resource admission, verified evidence and an independent acceptance decision. Real execution would also need stored attempts, pending returns, receipt reconciliation and separately authorized Landing. No draft result can cause any of these effects.

## Example

An observer covers one interval and records that nobody arrived. The assignment allowed that result, so its independent review can match. A follow-up needs an identified door. It still waits. In a separate history the log identifies the west door and the consumer confirms that fact. A later change to the entrance invalidates the earlier review.

## Focused checks

From `packages/madewell` with the package dependencies installed, the draft has its own typecheck and tests. The tests create disposable projects with synthetic rulings.

```sh
node_modules/.bin/tsc --project delivery/tsconfig.json
node --test delivery/proof/cartridge.test.ts delivery/proof/selection.test.ts delivery/proof/returns.test.ts delivery/proof/preparation.test.ts delivery/proof/software.test.ts
```
