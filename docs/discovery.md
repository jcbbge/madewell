# Interactive Discovery

Start at [the shape of Made Well](../FOUNDATION.md#the-shape-of-made-well). Explore and Discovery are conversations with separate entry points. A person can ask for Discovery using a transcript, a handful of thoughts, a set of Explore artifacts, or several of these together. They need no technical brief.

The [selected Discovery method](../packages/madewell/skills/discovery/SKILL.md) guides the collaborator. The [application](../packages/madewell/src/application.ts) enforces the transitions. The [operator pass](../packages/madewell/README.md#the-operator-pass) is the place for the missing context, corrections and choices.

## What determines the reading

Start with the question the person is trying to understand. Follow it across the material they actually offered. The same comment can come from a meeting, a typed thought, a dictated correction, an Explore find, or someone pointing at a sketch. There is no required meeting, interview or preceding phase.

| Independent choice | What to keep track of |
| --- | --- |
| Material and medium | What was supplied, whose words they are, which version, and what can actually be inspected. A description of a diagram leaves the unseen parts unknown. |
| Participation | An analyst reconstructs an account, a participant can influence what follows, a scribe protects the flow between the speakers. Any of them may read the same material. |
| Human knowledge | A person can speak as author, witness, participant, interpreter, expert or decision authority. Preserve the scope of each contribution. Only an explicit operator action changes work. |
| Method and access | The reading pins its selected cartridge. Live or blind access determines which checks and actions are available. A change of medium selects neither a provider nor an effort level. |

The collaborator works with the person and uses Made Well through their gateway. The server receives the selected evidence, keeps revisions, validates links and returns the current reading. It has no microphone or passive access to a chat. Recording a reading requires intent and identified material. A question about availability deserves a direct answer.

### How context changes a reading

1. Read what is present first. Separate direct evidence, participant context and interpretation. Keep the unknowns visible. A later correction is evidence about a prior occasion, with its own origin and time.
2. Prefer a check that costs the person nothing. If two plausible readings lead to different consequences, invite the person best placed to distinguish them to describe what happened. Ask one neutral question when appropriate. Wait for a natural opening as a scribe. Accept “I don’t know” and spontaneous corrections without running an interview.
3. Revisit the actual claim, its alternatives and the conclusions that relied on it. Show what changed and what survived. An explicit answer can settle an uncertainty without authorizing work. Give the person the option to leave findings open.

Suppose someone says “this one is hard to read.” The record establishes a legibility problem. It may leave the object unknown. A useful question at review is “What were they pointing to?” If a witness identifies one symbol and says a second speaker was joking about reprinting everything, revise the attribution, remove the inferred order and keep the unrelated address check. Do not erase the remark, infer assent or create a task. In a live conversation the witness may already have supplied both facts before the need to ask arises.

### How to evaluate it

Separate **extraction** from the source available at that point, **elicitation** of useful missing context including well-timed silence, and **integration** of the next contribution. Keep the initial response intact before revealing later material. A historical proposal can depend on knowledge an operator supplied in a separate chat. Classify each difference as source-supported, dependent on later context, unsupported or still unknown. Check additions against evidence independently. A historical record can be incomplete or mistaken.

The [replay examples](../packages/madewell/examples/replay/discovery/README.md) exercise the distinction. A scripted follow-up can test integration. It cannot tell us whether a real person would have volunteered the same information. Preserve that uncertainty.

## Archive and replay boundaries

The project ledger keeps the selected material on every authorized write. A local project uses SQLite and a shared project uses its own Rivet store. An export is a read of one saved scope. It creates no secondary store. The operator can recover the same record by ID from a fresh process.

`mw_archive` assembles a versioned, checksummed snapshot. It includes the structured reading and selected evidence, original and revised conclusions, and the exact replies supplied at review or amendment time. A missing reply stays missing. Material supplied for a live session can include a named transcript. The server cannot see surrounding speech or client messages that were never submitted.

The [archive replay procedure](../packages/madewell/examples/replay/discovery/README.md#start-from-an-archive) uses the recorded contribution order, keeps prior outputs out of model inputs and makes later observations available only at the appropriate point. Use the original method only when deliberately selected. A hash verifies equality with the saved content. It confers no authority.

## What survives from Arc V3

| Original responsibility | Current experience | What the application checks |
| --- | --- | --- |
| 0 and 0.5 · Declare and load context | A live conversation or a blind comparison. Distinguish the original from operator notes. | The method text and hashes belong to the reading. Blind readings skip Ground, stay out of the shared inbox and cannot stage. |
| 1 and 1.5 · Classify and map topics | Name the people present and offstage, their purpose, phase, signal density and topical spans. Keep the whole source with one analyst. Split only independent inspections. | A complete topic map for every source. Each topic intersects evidence. A unique quote resolves to exact bytes. |
| 2 · Seven lenses | Product friction, the people in the room, technical constraints, integration seams, actual practice, method problems and subtext. | Each lens is explicit. Empty is legitimate. Subtext requires another plausible reading and attribution. |
| 2.5 · The One Thing | State the insight that changes the next decision. | A single line in the saved reading. Its quality is a human judgment. |
| 2.6 and 7 · Compression and synthesis | Compare speakers, vocabulary, contradictions, missing decisions, exaggeration and convergence. | Paired evidence spans every source. A specification accounts for additions, losses and retained material. |
| 2.7 · Ground | Compare with existing work and decisions. Read the project in its own vocabulary. Distinguish shipped code, observed behavior, missing access and scoped absence. | Local WorkUnit and decision matches are computed during review and checked again on confirmation. An optional Git search identifies files and history at a pinned revision. Reported evidence needs human interpretation. |
| 2.8 · Operator pass | Show the draft first. Preserve exact human words, attribution, time, the previous interpretation and the revised row. | Only an operator confirmation can create a staged proposal. A correction waits for reconciliation. The operator can leave the rest pending. |
| 3 · Route | Cite what exists, restate a specific gap, propose a new outcome, withdraw, record context, ask or route a method finding. | Each finding gets exactly one route. Related findings can share one finish line. No second project backlog is written. |
| 4 · Track questions | Keep an answer with the question it closes. A later artifact can supply evidence. Keep commitments with their owners and actual timing. | A blocking question holds only the affected choices. Actions never become tasks implicitly. |
| 5 · Meta | Give method problems a durable address. | The inbox derives from saved live readings. A Meta route cannot mint work. An operator can resolve it with evidence. |

## What the newer contract contributes

Every declared finding has a disposition. Each proposed outcome names its owner, scope, exclusions, observable condition and result. Each question names its owner and affected rows. A dependency names its producer, consumer, reason and the artifact needed. Rejected edges remain visible. A cycle or an unknown endpoint fails. A required producer is staged first or in the same atomic confirmation.

The brief, the detailed evidence and the inbox derive from the same versioned reading. A staged proposal can later be revised. Its current state lives on the WorkUnit. Read the unit to see subsequent changes. A promotion records a choice across exact revisions. Delivery and Landing remain closed.

## What requires judgment

No schema can know whether the analyst noticed an unspoken concern, used the correct repository or understood a demonstration. The analyst still has to inspect the cited evidence. A search result is a lead. A role-scoped observation needs the actual role, environment, time, action and result. With no access, state the gap and the cheapest observation that can close it.

For example, a telephone booking works for a person who can call during office hours. A request to book outside office hours may already have a solution through another channel. Inspect the available channels and ask what happened on the last attempt before proposing a new booking flow.

## Authority and source

The reference is Arc’s Discovery V3, updated 27 August 2026, especially Ground and the Operator Pass. The private recovery snapshot retains its source, earlier analyses and backtests. The current [Foundation](../FOUNDATION.md#work-decisions-and-attention) governs differences. The active implementation uses [one portable package](../packages/madewell/README.md). The older root cartridge, prompts and test fixtures are historical. Do not import them into a live reading.

No host integration decision changes here. See the [sourced installation boundaries](architecture.md) for gateway, runtime and client responsibilities.
