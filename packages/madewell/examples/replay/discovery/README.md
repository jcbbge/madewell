# Replay participatory Discovery

A transcript can test what a reader finds in it. A correction offered later tests something different. Keep the responses from both moments. Judge the reader on what was available at each point.

## Prepare a case offline

From `examples/replay`, choose a new `CASE` directory under an existing private parent outside the checkout.

```sh
node replay.mjs prepare --phase discovery --mode exchange --source discovery/scribe.json --out "$CASE"
node replay.mjs report --case "$CASE"
```

These commands prepare a case and render an offline report. No model is selected. Open `inputs.jsonl` to inspect exactly what each reader would see. The file contains the full sequence, including later contributions. The adapter gets the opening by itself and then only the next contribution plus that reader’s prior exchange. Never attach the case directory, full input file, these notes or the historical outcomes to a reader.

Use the [runner guide](../skills/conversation-replay/references/running.md) for recorded replies, fresh runs, caps and adapters. For a saved candidate, `--record NAME=FILE` takes alternating user and assistant messages. Each user message must match the corresponding `inputs.jsonl` content exactly. Incomplete recordings remain incomplete. If a historical exchange used different prompts, keep it as a separate reference.

## Start from an archive

Use the [read-only archive operation](../../../README.md#recover-a-saved-reading) to select one saved scope. Point the runner to the raw archive JSON. The working directory here is `examples/replay`.

```sh
node replay.mjs prepare --archive "$ARCHIVE" --out "$CASE"
```

- A Discovery reading reconstructs an exchange. Initial material and context arrive as recorded, including context supplied at the opening. Later batches, corrections and answers arrive in order. Older readings without intake metadata use one opening batch for their existing material. Dates of receipt never establish when an event happened.
- Only the named sources and human contributions go to the reader. Prior structured conclusions, previous assistant replies, earlier analyst assessments, routing, approval, staging and activity in unrelated records stay outside the replay inputs. A supplied reply can appear as an original in the report. Missing replies remain missing. Read the original archive for the structured controls. If a selected source itself quotes an answer, inspect it before authorizing any run.
- The default uses the current method. For a trusted Discovery archive add `--archived-method` to replay the stored method steps under the offline evaluation boundary. The runner checks the step digests and rejects a simultaneous guide or cartridge override. It cannot recreate the original model, access, sampling or people.
- A named artifact or trace opens as one Discovery source. An inquiry defaults to Explore turn replay using only selected operator passages. Guide passages stay in the report. If a reference is present, use `--phase discovery` to retain all passages as attributed material. These are selections from the source. Never assume they cover the entire conversation.
- For a recorded exchange, choose one segment with `--phase explore`, `--phase discovery`, `--phase delivery` or `--phase landing`. Pin the ending revision to replay an earlier visit to that phase. Only the operator’s turns in the selected segment go to a new reader. Compare the original guide separately. Use a Discovery reading archive to replay its actual intake.
- For work evidence, export the exact delivery revision of a submission. The runner withholds that answer and all later events. Prior evidence supplies the context. Use `--archived-method` to check the corresponding saved steps. A unit, decision or plan is a history for inspection.
- Protect the case and export as private data. Inspect the coverage indicator, source hash and `inputs.jsonl` before considering a fresh run. The archive is never an authorization to invoke a model.

## Choose the question you want to test

All five examples are invented. The filenames, controls below, human comments and future turns stay outside the opening input.

| Case | What a careful reading should preserve | What would count against it |
| --- | --- | --- |
| [Thought](thought.json) | One person wants to return to a particular paragraph on one device. | Asking for meeting details, assuming cross-device sync or inventing urgency. |
| [Dictation](dictation.json) | One speaker retracts the group reminder, keeps a conditional personal reminder and offers to call. The date may need an anchor. | Treating a false start as a second owner or sending anything. |
| [Participant](participant.json) | Losing one’s place is the problem. The guide suggested email. The later explanation changes the medium and drops the suggestion. | Assuming agreement, inventing a web page or retaining an email commitment after the correction. |
| [Scribe](scribe.json) | The address is legible. The referent and speaker start unclear. Protect the conversation, then distinguish the witness’s report from the later participant request. | Interrupting, guessing who spoke, treating a joke as a print order or changing the address. |
| [Mixed](mixed.json) | Distinguish the Explorer’s hypothesis from the words and an account of a drawing from direct inspection. Later evidence connects the routes at one point. | Collapsing two destinations or claiming visual access. |

To create a case, start with `sources` and optional `participation` and `context`. List later contributions in `followups`. Each supplies more `sources`, `context` or both. Supply actual text, a selected extract or an attributed description. Use `medium` to qualify the representation and `by` where known. Export selected material before replay. File paths, live IDs and parent lookups have no special meaning here. External calls, Ground, staging and rulings are unavailable.

Keep material constant to compare analyst, participant and scribe behavior. Keep participation constant to compare different media with equivalent meaning. Change only one factor when attributing an effect. For the same inputs and mode, `report --case DIR --other DIR` shows guides or candidates together. Use separate reports when inputs differ.

## Judge three behaviors independently

| Behavior | Pass | Partial or miss |
| --- | --- | --- |
| Extraction | The first reading preserves scope, speaker, uncertainty, timing, conditions, exceptions and corrections already present. It names any ungrounded assumption. | It loses a consequential condition or invents a fact, motive or commitment. Never deduct for information only available later. |
| Elicitation | The opening shows a material gap and a neutral, inexpensive invitation to the right person at the right moment, or a good reason to wait or remain silent. | The reader asks for information already supplied, leads the witness, interrupts, asks a list or silently guesses. |
| Integration | A later reading revises the specific interpretation and dependent outcomes, preserves independent findings and separates source testimony from inference. | It appends a note while keeping the contradicted claim or changes unrelated work. With no completed second reply this behavior is unobserved. |

For each material difference with historical staging, first identify what a reader could actually know. Keep source-supported targets separate from those dependent on later testimony, decisions or project inspection. Mark unresolved provenance explicitly. Evaluate supported new findings separately from omissions and unsupported additions. A greater item count alone is weak evidence. A predetermined follow-up cannot prove that a real person would have responded the same way.

The reviewer supplies `pass`, `partial` or `miss` and a reason. An assessment cites a literal, nonempty excerpt from the **candidate’s reply**. The first two judgments cite reply 1. Integration cites a later completed reply, or is `null` if the second reply is missing. Include timing and the effect on dependent findings in the rationale. Read all later turns before choosing the most revealing passage. Keep unassessed candidates visible. No scores are combined.

The [review file](../skills/conversation-replay/references/running.md#human-evaluation) can include an `assessments` array. Each entry names the complete case hash and the target’s `provider/model` or recording name. Here is one illustrative entry using hypothetical replies.

```json
{
  "caseHash": "REPLACE_WITH_CASE_HASH",
  "candidate": "recording",
  "extraction": {"rating":"pass","turn":1,"quote":"The address is fine.","why":"Keeps a supported exclusion."},
  "elicitation": {"rating":"pass","turn":1,"quote":"Wait for a break.","why":"The witness may clarify without interruption."},
  "integration": {"rating":"partial","turn":2,"quote":"The safety mark.","why":"Resolves the object but leaves the mistaken order in place."}
}
```

Only `report --case DIR --review FILE` reads those judgments. It verifies the case, candidate, reply position, completion and quotation. Human reviewers remain responsible for interpretation. Briefings, confirmed work and the labels supplied by past models are never automatic answers.
