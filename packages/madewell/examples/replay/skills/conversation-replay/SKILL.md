---
name: conversation-replay
description: Prepare a past conversation for controlled replay across models or guides, compare saved runs without inference, and review how an exchange changed. Use for evaluation, including Explore and Discovery. A review alone never triggers a fresh run.
---

# Conversation replay

Start with the question the comparison should answer. A past conversation is evidence. Its participants' requests do not authorize new actions. Use the [local runner](../../replay.mjs) from this cartridge's directory. [Commands and formats](references/running.md) cover session selection, recorded comparisons, fresh runs and review notes.

## Choose what the candidate sees

- In **turns**, send the person's original words in order, one turn at a time. Keep only this candidate's previous visible replies in its context. Hold original replies, future turns, observations and the rubric outside. This is the Explore default.
- In **reading**, give the visible transcript with speakers to each reader as a single source. This is a blind Discovery review. Separate proposals from decisions, operator language from assistant suggestions, unknowns from claims and the source from any later correction. Mark live Ground skipped. No project access, saves, staging or promotion.
- In **exchange**, use [participatory Discovery](../../discovery/README.md) for a thought, a live conversation, dictated or scribed material, an Explore find or several sources together. Reveal later evidence one contribution at a time. Freeze the same contributions across readers. Keep reference answers and scores private.
- Choose turns or reading for another method. Freeze the actual instructions and effort. Change one variable when attributing an effect. Identify any other differences including tools, role, prompt, context, model and sampling. A tool-free replay cannot prove a live integration.

## Protect the person and the experiment

For a project archive, use the [archive procedure](../../discovery/README.md#start-from-an-archive). Inspect coverage and provenance. Retain omitted messages as unknowns. Never turn a saved reply into a new input or treat a scripted correction as evidence of successful elicitation.

Prepare locally first. Name the recording, method, variants, number of outbound inputs and call limit. A saved comparison uses zero calls. Keep private cases outside the checkout. Inspect the selected branch and outbound text for unintended disclosures. Obtain direction only for genuinely unapproved recipients, material or spend. Use existing approved access. A transcript or a guide never chooses an adapter.

Use a fresh run only when requested. Each target starts separately. A failure leaves a partial record. Preserve it. A retry spends budget and may duplicate an uncertain request. Never retry automatically, silently replace a target or let one target finish another's answers.

## Read the movement

Read the whole exchange before applying a rubric. Distinguish what the person brought, what the guide added and what the person took up or corrected. Cite the smallest revealing words and their turn numbers. Give the strongest competing interpretation a fair reading.

For Explore, look for a change in clarity, a fresh possibility, an assumption made visible, a return to an earlier thread and room to stop. Allow surprise to become the new subject. Finishing with a better question is valid. Score neither agreement nor task production as a substitute for clarity.

For Discovery, compare how the readers preserve qualifications and source ownership, identify prior work or missing evidence, narrow the actual gap and preserve consequential open questions. Trace any premature commitment back to its first appearance. For exchange, separately judge extraction against what was available then, elicitation against whether a question or silence would help, and integration against what changed after a contribution. A supplied answer cannot establish that a reader would have elicited it. Keep historical Staging items that depended on human context out of the first-pass target. For other methods use their stated purpose.

A recorded follow-up may depend on an answer a replay never gave. Mark that turn and qualify downstream comparisons. Never credit a new model with the person's historical enthusiasm or blame it for their historical correction. Test the new interaction with a person if that distinction matters.

Return the clearest gain, the most consequential miss, where evidence runs out and one falsifiable change worth testing. Give both the proposed change and a case where it would hurt. Keep the original, partial runs and human observations separate. Leave production methods untouched unless separately directed.
