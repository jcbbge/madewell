# Made Well — full method-library dossier

**For the cloud lead: read [HANDOFF.md](HANDOFF.md).** It assigns the remaining phase-method content and shared guidance within the existing [v7 plan](../../v7/PLAN.md), primarily W2. Start with the repository's [AGENTS.md](../../AGENTS.md) and governing [foundation](../../FOUNDATION.md).

Josh approved the baseline analysis and requested that the analysis, assessments and cloud-agent assignment live in this repository. This directory preserves the complete analysis—not just its chat summary—and makes the next work assignable without reconstructing the conversation.

**Current source collection:** [PROMPT-COLLECTION.md](PROMPT-COLLECTION.md) inventories existing phase/effort material against the later MadeWell and agent-core revisions it names, including recovered Landing Light content and the remaining deeper-effort gaps. It also preserves the newly supplied shared meta prompt unchanged, without replacing Brainstorm's canonical posture or activating instructions. The original analysis and handoff below retain their historical baseline and are not current missing-content reports.

## Check the collection

From the repository root, run `npm run check:prompts`. This calls the [repository-owned checker](../../test/tooling/check-prompt-collection.py), adapted from the original scoped collection check. It requires Python 3.9+, Git, npm and network access to the two public source repositories; no npm install, private credentials, `.amp` files or local Git history is needed. It also works in a source export containing the tracked files. Success prints JSON with `ok: true`; integrity failures print JSON with the affected reference/file and recovery guidance, and exit nonzero.

The check validates eight ordered phase rows, Delivery nesting, all 24 explained Light/Focused/Deep statuses, inline Markdown links in this README and the collection, local and pinned-source ATX heading fragments, immutable GitHub object paths, both complete source inventories against their deliberately pinned upstream revisions (bytes, hashes, blob IDs and notices), and the independently anchored 6,604-byte original attachment. `Gap:` and `Conditional source:` are valid statuses; the checker does not require a fixed number of gaps or author missing tiers. The original attachment remains unassigned and inactive.

By default, the command clones disposable public Git mirrors and removes them afterward. For offline/repeated checks, provide existing complete mirrors: `npm run check:prompts -- --upstream /absolute/agent-core-public.git --madewell /absolute/madewell.git`. Neither mirror's HEAD must be current: the referenced full revisions must exist. `--root /absolute/source-export` selects another collection tree; `--help` lists the options. Source lookup failures are failures, not skipped checks. Deliberate snapshot/pin changes require custody review and a corresponding checker update; do not refresh canonical sources merely to make the check pass.

Run `python3 test/tooling/prompt-collection-regression.py` for the [independent CLI regression controls](../../test/tooling/prompt-collection-regression.py). It accepts the same two mirror options, clones once by default, and exercises pristine/extra-gap successes plus deliberately broken copies without editing the collection. The final JSON summary and nonzero exit identify failures; this scoped check is separate from the product-wide test suite.

This is a scoped integrity check, not a general Markdown parser, prompt-quality evaluation, proof of remote web availability, or runtime activation. It resolves the inline-link/ATX-heading syntax used here; the retained external attribution URL is allowlisted but not fetched. It does not police arbitrary runtime edits: independent acceptance must separately compare active prompts/configuration to the accepted base. No runtime binding or canonical prompt is changed by running it.

## Contents

| File | Purpose |
|---|---|
| [PROMPT-COLLECTION.md](PROMPT-COLLECTION.md) | Current phase-by-effort source inventory, separate core/domain/project collections, upstream pins/notices and explicit gaps; no new runtime behavior. |
| [Original shared prompt](sources/b21bd6b9-pasted-text.txt), [provenance](sources/PROVENANCE.json) | Exact attachment bytes for “Ambitious, grounded collaboration,” retained for later cleanup with no assigned phase or effort. |
| [CLOUD-PROMPT.md](CLOUD-PROMPT.md) | Copy-ready system/launch prompt for the cloud lead: source discovery, first assignments, ownership, verification and reporting boundaries. |
| [ANALYSIS.md](ANALYSIS.md) | Full ontology/topology, phase contribution contracts, shared processes, current-code overlay, tool/skill reuse inventory, proposed effort recipes, next-work sequence and source register. |
| [ontology.json](ontology.json) | Structured analysis: 54 concepts, 60 relationships and four diagram views. Includes the settled default composition and explicit Landing-content gap. **Not executable configuration or a new product schema.** |
| [HANDOFF.md](HANDOFF.md) | Source-grounded cloud assignment: reuse/build boundaries, canonical-source custody, shared contracts, seven bounded responsibility units, file ownership, dependencies, eighteen acceptance cases, stop rules and reporting. |

## How it fits

```text
FOUNDATION.md       settled product law
v7/PLAN.md          composition, skill loading, handoffs, MCP and integration
brainstorm/         approved Brainstorm source seed + effort/access direction
this dossier        full baseline + remaining method-library assignment
```

Preserve `brainstorm → discovery → delivery → landing`, with `ideation → planning → implementation → verification` inside Delivery. Components remain independently usable and recursively composable; Ground/Rumen span functions rather than add stages. The library supplies methods, not a workforce. Selection never supplies execution authority.

**Recommended first content slice:** extract Discovery's seven existing methods, with shared guidance and independent test design. Then package the four Delivery responsibilities and hand accepted units to the existing integration owners. Landing stays gated on its canonical content; do not redefine it as deployment, cleanup, publication or completion.

Light remains the free default for shipped base processes. Focused/Deep need meaningful authored work recipes and trusted managed-access enforcement; public ordinary skills remain usable independently. Required safety, privacy, correctness and evidence are not paid-only features.

## Source and publication boundary

The original assessment inspected MadeWell `4edce7b2706a73f90adad5ba601fd2fea3730d93` and agent-core `9addbffae9d600f40dd334ad97bb24c6b0a0c7b7`. The complete local analysis/JSON were transferred here with source links made portable and original-assessment framing clarified. Their analytical content and graph/defaults were retained. Reconcile subsequent source changes before implementing.

New generic skill bodies follow the upstream-first ownership described in HANDOFF; MadeWell owns its bindings and deliberate source snapshots. An unavailable upstream publication path does not justify a second canonical fork or a fabricated revision. The public upstream must receive no private operational material.

This dossier adds documentation only. It does not deliver new method bodies, a skill loader, MCP server, paywall, behavioral passes, host activation or deployment. Its acceptance cases are requirements, not results. Source publication does not expand downstream implementation/publication authority.

## Copy-ready cloud assignment

Use [CLOUD-PROMPT.md](CLOUD-PROMPT.md) for the full launch prompt. The short assignment below remains a summary.

> Read `AGENTS.md`, the governing `FOUNDATION.md`, the complete `v7/PLAN.md`, and `dossiers/method-library/{README.md,ANALYSIS.md,HANDOFF.md}`. Use `brainstorm/` as the existing approved seed. Execute the assigned method-library scope through M0–M6: reconcile actual source/access/contracts first; extract Discovery, Delivery and shared guidance as portable ordinary skills; preserve canonical upstream ownership, effort/access boundaries and independent acceptance; hand accepted content to the existing v7 integration owners. Recover Landing's canonical source rather than inventing its behavior. Resolve inspectable choices yourself, retain named gates only on dependent slices, and report YES/NO with actual artifacts/evidence through this cloud assignment. Do not duplicate the runtime, dispatch work through selection, claim unperformed checks, publish packages, activate billing or change live systems without separate authority.

The assigning lead fills real sender/receiver/work identities and the acceptance owner before delegation. Reading this prompt does not create those identities or authorize unassigned repositories.
