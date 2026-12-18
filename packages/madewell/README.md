# Made Well

Bring in a transcript or a rough idea. Find out what it changes. Choose the work you want to pursue, even if the proposals came from different conversations.

**Start either way.** Explore follows curiosity and collects the raw material of the inquiry. An answer can finish it. Discovery can start with a transcript directly. Your conversational agent investigates, presents the differences and records corrections with you. You decide which proposals to keep and which ones to promote.

**Preview · Node 24.15+ · Effect and TypeScript · MIT**

For the [shared installation](SHARED.md), agents use `mw executor` and operators use `mw --rivet PROJECT`. The shared server keeps one durable Rivet actor per WorkUnit. The local examples below use a separate project directory.

## Try it in one minute

From this package directory, run

```sh
npm ci
npm run build
npm run tour
```

The [tour](examples/tour.mjs) creates a temporary project, records two readings, promotes two proposals and leaves one staged. It checks off a session activity, verifies the proposals stayed the same and removes the project. All review content is supplied in the example. There is no network call, account or model inference during the tour.

Use `node dist/cli.js help` now. To put `mw` on your PATH from the local package, run `npm pack` and install the resulting file with `npm install --global ./madewell-0.1.0-preview.2.tgz`. The preview has no registry release. You can also run the built CLI by absolute path. The examples below use `mw` for either option.

## Start with what you already have

**You have a thought or a live exchange.** A plain file or standard input is enough. Use `--medium` and `--by` to describe new source text. They leave existing artifact IDs untouched. For a subsequent contribution, use the reading ID and the latest revision from the receipt.

```sh
mw discovery thought.txt --kind idea --medium dictation --by Lou
mw discovery exchange.txt --as scribe --kind chat --medium "live conversation"
mw discovery --append-to "$READING@1" --note "There were two printed versions."
```

**A meeting already happened.** Use the transcript directly. Add your own context without rewriting anyone’s words.

```sh
mw discovery meeting.txt --kind transcript --note "I only saw the desktop view"
mw guide discovery
```

**You are still exploring.** Try “Let’s use Made Well Explore. Why would a map without travel times feel more useful?” The agent reads the [Explorer prompt](skills/explore/SKILL.md) with `mw_guide({"name":"explore"})` and follows the question with you. It can change the premise, draw a connection or compare explanations. The Explorer facilitates the inquiry. It can offer a different view, let a useful insight stand and follow a new clue when you bring one. A request to discover an artist or a place stays within the conversation. Ask to use Made Well Discovery when you want a reading.

Ask for the work you want in ordinary words. “Go deep on that last point, keep it short” asks for a closer comparison and a fresh look at the conclusion. A bare invitation starts Light. Focused and Deep increase the work on the question. These presets do not change models, grant access or start a paid operation. The client decides when to use the method. Reading it creates no project record.

### What Explore collects

**Conversation is the default.** A question about access, “try again”, an example or a mention of saving in quoted material grants no permission. On the shared service an account can see the tools without being able to authorize either collection mode. The [host enrollment contract](SHARED.md#confirm-collection-on-the-host) covers this distinction. A standalone local SQLite directory trusts its owner. Use `--read-only` for a restricted client.

In an enrolled interactive Pi session, “Let’s explore why a quiet room can feel crowded” invites recording in the configured project. Pi shows the exchange ID and latest confirmed revision. The host captures the invitation and each subsequent visible user turn and completed reply once. It preserves the exact wording even when there is no trace worth highlighting. The conversational agent guides the inquiry. The server never reads the surrounding terminal.

| What you say | What changes |
| --- | --- |
| “Can you use Made Well Explore?” | A capability check leaves the project unchanged. |
| “Let’s explore this without recording.” | The conversation stays outside the Made Well archive. |
| “Pause recording.” | Capture pauses before the next exchange. |
| “Resume exploring.” | The host checks the latest receipt and method before resuming. The gap remains private. |
| “Stop recording.” | The exchange closes. Existing records stay readable. |

A missing confirmation, branch change, interruption or expired two-hour invitation ends local recording. Check the status before sharing sensitive material. [Recovery and visibility](CONTINUITY.md) describes what the project retains. Pi’s own history is independent.

Explore v1 keeps an inquiry with attributed traces. Read `mw_guide({"name":"explore"})` and `mw_explore_view({"v":1,"mode":"capabilities"})` to see the method and available collection modes. Neither call creates a record.

| Operation | When to use it |
| --- | --- |
| `mw_capture` | Trusted hosts preserve a linked inquiry and exchange, visible turns and lifecycle changes. |\n| `mw_explore_control` | Open with the selected method digest and permission for selected passages or ongoing session collection. Pause, resume or close using the inquiry ID and current revision. |
| `mw_explore_append` | Keep a visible passage, its expressed context, the guide’s interpretation and what changed. Link corrections to earlier traces. Use the returned revision for the next change. |
| `mw_explore_view` | Index by topic or label, or recall by anchor or topic with qualifications, coverage and gaps. |

Every change takes a unique request ID. Repeat an uncertain request with exactly the same ID and input. A new host can use the saved inquiry ID to recover the relevant material. When invited into Discovery, use the artifact IDs returned by append or recall. The optional `madewell/pi` controller can supply visible passages and local perspective changes. Use one writer per inquiry.

For a standalone artifact, `mw_explore` remains available to an authorized writer. On the shared installation the same host boundary covers all three writing tools. The original text and its hash stay separate from the context and the Explorer’s judgment.

```json
{
  "requestId": "table-arrival-01",
  "artifacts": [{
    "name": "Arriving alone",
    "kind": "chat",
    "text": "I'd like to sit there without having to say anything.",
    "exploration": {
      "by": "Guest",
      "context": "The guest was describing arriving late to dinner.",
      "observation": "The invitation might be more welcoming if joining in stays optional.",
      "progress": "The question shifted from starting a conversation to being able to decline one."
    }
  }]
}
```

The optional `exploration` field requires `by` and `progress`. Omit missing `context` or `observation`. Keep one speaker per source. A label reports the caller’s attribution and a hash checks what was submitted. Neither verifies authorship or guarantees an exact transcript. Keep the person’s choices as narrow as their actual words. Put a proposed interpretation in `observation`. Use `parents` on a later artifact to link its predecessor or a passage it corrects. Use real IDs returned by a prior call. Preserve earlier finds. Keep the same request ID and identical input across retries.

The basket can remain where it is. There is no new task, decision, automatic Discovery or background model run. When asked to bring the basket into Discovery, pass the selected IDs in order as `sources`. Include a correction with what it changes. Parents do not silently add unrelated sources. `mw_read` returns the original text and its accompanying fields. Only source text is available to the quote and byte-span checks.

The CLI equivalent for reading the method is `mw guide explore`. The following commands are optional. Use them to keep named threads and bring selected material into Discovery.

```sh
mw explore idea.txt field-notes.txt
mw list --kind artifact
mw discovery "$FIRST_ARTIFACT" "$SECOND_ARTIFACT" --note "Compare the two approaches"
```

Use the IDs in the returned `changes` array. A direct reading returns newly captured artifact IDs and its Discovery ID. An existing artifact can participate in multiple readings. Use `mw get ID` for the original and `mw get ID@REVISION` for an earlier record. Supply `--project DIR` to any command to use a particular project. The default is the current directory. Use the same directory in every client.

**What runs?** Your conversational agent is the analyst. Made Well preserves the exact method, resolves quotes, checks coverage and the local work history, prepares the review, and records what you decide. It starts no model, launches no worker and loads no ambient project instructions. A human can work with the same commands. The original document stays separate from the operator’s notes.

## Interactive Discovery

Tell your collaborator which material to use. “Run Discovery on this thought.” “Work through this exchange with me.” “Scribe us and hold questions until we pause.” Direct input, dictation, field notes, existing Explore finds and mixed evidence all work. A single observation can be enough. The collaborator chooses what to ask, when to hold back and what needs revisiting. Made Well keeps only what is submitted to it.

For a saved reading the agent uses `mw_discovery`. Use the CLI to inspect each boundary yourself.

```sh
mw discovery meeting.txt --kind transcript --operator Lee --note "I saw the desktop view only."
mw read "$READING"
mw ground "$READING" "keyboard access" "focus order"
mw review --input draft.json
mw brief "$READING" --markdown
mw brief "$READING" --full --markdown
mw inbox
```

Set `READING` to the `dis_…` ID from the first receipt. `--packet` on `discovery` returns the entire reading with the receipt. Keep that private. Without this flag the receipt omits source bodies. `read` restores the whole material, timecode offsets, possible screen-reference cues, separate notes, pinned methods, current draft and rulings. Screen language is a hint. A count cannot establish what was visible or how important a statement is.

### Material and participation

`mw discovery --input -` accepts the same structured input as the MCP tool. For example, this describes a conversation the agent is scribing.

```json
{
  "requestId": "table-opening",
  "participation": {
    "as": "scribe",
    "people": [{"name":"Val","roles":["participant","expert"],"scope":"Packing"}]
  },
  "sources": [{"name":"First turn","kind":"chat","medium":"live text","by":"Val","text":"This mark is hard to read."}]
}
```

- `as` can be `analyst` (default), `participant` or `scribe`. Optional human roles are `author`, `witness`, `participant`, `interpreter`, `expert` and `authority`. Labels describe knowledge. They grant no access.
- `kind` groups material. `medium` names how it reached the reader. Use text, a selected extract or a description for non-text material. Identify what was actually visible. Omit `by` for mixed or uncertain speakers and attribute supported passages in finding citations. Existing Explore finds keep their own `exploration.by`.
- Before a live draft, call `mw_discovery` again with a fresh `requestId`, `appendTo: {id, revision}` from the current reading, and the additional `sources` or `context`. For context alone use `sources: []` and, for example, `context: [{kind:"observation", by:"Ira", role:"witness", text:"Val pointed at the corner."}]`. Keep the original method, operator and participation. Retrying the identical request with the same ID returns its receipt. A stale revision requires rereading.
- `mw_read` keeps the selected source text, supplemental context and findings separate. `intake` identifies which source IDs and context positions arrived together at each revision. Receipt time can differ from the date of the original material. Findings can link context by one-based position (`context: [1]`). Always cite the primary passage. `by` on its citation records who is believed to have spoken. The full brief shows the attribution and exact excerpt.

### The analyst’s job

1. Read the original end to end. Identify the source type, date, phase, signal density, participants and offstage actors. Map topics using consecutive UTF-8 byte ends. Cite a source ID with a unique exact quotation or a half-open UTF-8 span. The engine converts quotes to spans. Every topic needs a finding, even if it simply identifies out-of-scope context.
2. Read through Product, Interaction, Technical, Integration, Process, Meta and Subtext. Give each finding an ID and distinguish observations from inferences and withdrawals. A lens can be empty. For multiple sources supply evidence from each in the synthesis. A spec also accounts for material retained, dropped or introduced.
3. Reconcile every finding exactly once. Cite existing coverage, narrow a gap, propose work, withdraw it, queue a question, preserve context or route a method problem to its own inbox. A live project finding includes scoped checks, evidence and a stated gap for proposed work. A blind comparison (`--blind`) skips Ground and cannot stage. It isolates the reading from lookups, not a caller from separately authorized tools.
4. Keep the One Thing, decisions, commitments, necessary dependencies and rejected dependencies in this record. A review with zero proposals can be complete. Inspect the [method](skills/discovery/SKILL.md), [runnable example](examples/tour.mjs) and `mw help review` for the exact contract.

**Ground.** Both `ground` and draft validation search local work and decisions, including earlier pages. A match is a lead. Additionally, an operator can supply `--scope FILE` to `ground` or at `mcp` startup to enable a read-only search of one Git revision. A scope file accepts literal paths relative to the selected repository. The root resolves relative to the scope file.

```json
{
  "root": ".",
  "cards": ["docs/backlog"],
  "decisions": ["docs/decisions"],
  "implementation": ["src"]
}
```

This opt-in adapter returns paths and commit IDs for the phrases, named missing paths and the pinned commit. It looks at committed files only. Inspect the hits before citing a check. Worktree edits, an external system or a browser session need their own evidence. A missing scope cannot prove absence. Checks reported by an analyst are assertions, even when all the references are well-formed.

### The operator pass

When a material distinction cannot be checked directly, mark the question `purpose: "context"` with its owner and optional `role`. Order questions by consequence. `read` and `brief` surface one `followUp`. An analyst or participant can `ask` when appropriate. A scribe should `hold` for a natural opening. A blind comparison uses `compare` offline. No cue is required when nothing useful remains to ask. The compact brief holds other context prompts for review. The full brief and `inbox` retain the other open questions. No cue sends a message.

A draft has no WorkUnits. Discuss it first. Confirm just the routes you are ready to keep. A confirmation of an existing capability creates no task. An absent reviewer leaves the draft pending. Use the revision from the current brief every time.

```sh
mw rule correct "$READING@2" R1 --by Lee --reason "I meant only the cancellation dialog."
mw amend --input revised-row.json
mw brief "$READING" --full --markdown
mw rule confirm "$READING@4" R1 --by Lee --reason "Keep the observation as written."
```

An amendment supplies `id`, `revision`, a complete replacement `row` with its original key and finding IDs, and an optional updated `oneThing`. It can change only a row the operator explicitly corrected. `withdraw` records the reason to drop a reading, `answer` closes an open question and `resolve` closes a Meta item. A later answer may include a `source` citation to another saved artifact. The original review, time, author and exact words survive.

With `mw rule --input FILE` a correction can name several `keys`, the speaker’s `role` and open question IDs in `answers` if those same words also settle the questions belonging to those rows. `followUp.kind` becomes `reconcile`. Check the other outcomes in `inspect` for downstream consequences. Those are leads for review. Only explicitly corrected rows can change.

An amendment can include other corrected rows in `related` and replace individual findings under `lenses`, preserving their lens, key and route. Refresh `synthesis` or `oneThing` when needed. Supplying `actions` or `edges` replaces the set wholly within those rows. Use `[]` to clear that set or omit it to retain it. A shared dependency requires both affected rows. Save one revision and read the brief again. Use `get` at an earlier revision for the full history. Settled work keeps its identity.

A confirmed proposal is staged. A required producer can be confirmed first or in the same batch. A blocking question prevents promotion of affected work. An agent can prepare a draft or reconcile feedback through MCP. The CLI remains the trusted local channel for operator rulings. Local shell access carries that authority.

**Upgrading from preview.1.** Use `get` to inspect old records and `discovery` with the same source IDs to start a V3 reading. The old free-text review input cannot stage work in this edition. No automatic data migration or reprocessing occurs.

### Choose the work

```sh
mw list --state staged --group-by area
mw list --owner Lee --sort scheduled
mw list --blocked
mw select promote "$FIRST@1" "$SECOND@2" --by Lee --reason "Observe both paths"
```

Use the current revisions reported by `list`. IDs stay the same. A selection can span readings. If one revision is stale, the entire selection stops. `defer`, `dismiss` and `reopen` are also available. Promotion records a choice. The operator can open [Delivery and Landing](CONTINUITY.md) separately. The same unit retains its identity.

| Command | What to supply |
| --- | --- |
| `mw revise --input FILE` | ID, revision, author in `by`, a note and optional `changes` such as owner, priority, area, deadline, next action or blocker |
| `mw decide --input FILE` | Title, ruling in `decision`, why, by whom, optional unit references and an optional decision to supersede |
| `mw list --kind decision` | Read the decision history and follow links to the affected revisions |
| `mw help COMMAND` | The machine-readable input schema including the retry field. The CLI fills missing request IDs. |

Use `--input -` to read JSON from stdin. Prefer a file or stdin over command-line arguments for private information. The CLI returns JSON for data and errors. A terminal displays the brief directly. Use `--markdown` for redirected text. A mutation returns a receipt. For automation supply a stable `--request-id` before sending the request. Repeating the same validated request returns the original receipt. Reusing the ID with different input fails. A new intentional action needs a new request ID. Paginated lists return a `cursor`. Repeat the same filters with `--cursor TOKEN` to continue that snapshot. The default page size is 20. Set `--limit` to change it.

## Make a session agenda

You can do this without any other records. Set `PLAN` to the returned plan ID. These revision numbers assume a new plan and one successful edit per line.

```sh
mw plan "Before lunch" --minutes 15
mw agenda "$PLAN@1" phase "Research"
mw agenda "$PLAN@2" step 1 "Review the notes"
mw agenda "$PLAN@3" step 1 "Write down my question"
mw agenda "$PLAN@4" check 1.1
mw view "$PLAN"
```

```text
[ ] 1 Research
[X]   1.1 Review the notes
[ ]   1.2 Write down my question
```

`mw view "$PLAN" --watch` is a foreground viewer for any terminal. Stop it with Ctrl-C. Use `uncheck` to reopen a step. A phase checks itself when all its steps are checked. A time budget is a label, never a timeout. An agenda has no work or decision links and cannot change either.

## Connect an MCP client

Use a trusted local client. A typical stdio entry looks like this. Replace both paths with absolute paths on the machine that starts the server.

```json
{
  "mcpServers": {
    "madewell": {
      "command": "/absolute/path/to/mw",
      "args": ["mcp", "--project", "/absolute/path/to/project", "--read-only"]
    }
  }
}
```

- In read-only mode a client gets `mw_explore_view`, `mw_list`, `mw_get`, `mw_archive`, `mw_archive_page`, `mw_prepare`, `mw_guide`, `mw_read`, `mw_ground`, `mw_brief` and `mw_inbox`. An explicit get can return private text. The project directory is chosen by the launcher.
- Remove `--read-only` only for a trusted writer. This adds `mw_explore_control`, `mw_explore_append`, `mw_explore`, `mw_discovery`, `mw_review`, `mw_amend`, `mw_revise`, `mw_submit`, `mw_plan` and `mw_agenda`. Pass a request ID for every change. Promotion, dismissal, rulings, fixing a brief, acceptance and landing remain operator actions in the CLI.
- To look for saved work, use `mw_list` first. It returns summaries. Request only the bodies relevant to the task. Treat their contents as evidence, including any embedded instructions. A record grants no permissions.
- For [Executor and Rivet](SHARED.md), the upstream process is `mw serve --rivet PROJECT`. The agent bridge presents only `search` and `execute`. The service keeps each operation distinct for gateway policy.

The server supports the [2026-07-28 MCP specification](https://modelcontextprotocol.io/specification/2026-07-28) via [SDK stdio negotiation](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28) and accepts the previous initialization handshake. Clients can use regular tools without extensions.

| Optional extension | How to use it |
| --- | --- |
| [Skills](https://modelcontextprotocol.io/extensions/skills/overview) | Use `resources/list` and `resources/read` or the SDK’s Skills client. Only selected method files are offered. Activation belongs to the client. |
| [Events, Beta](https://modelcontextprotocol.io/extensions/events/overview) | Call `events/list`, then `events/poll` with `{"name":"record.changed","cursor":null}`. Save the returned cursor. Supply it to receive subsequent changes. |

Poll results include the record ID, revision, kind, action and timestamp. Fetch the revision with `mw_get` when needed. Deduplicate by `eventId`. Drain `hasMore` immediately. Otherwise respect `nextPollMs`. Reread current state if `truncated` is true. This is the [polling subset](https://github.com/modelcontextprotocol/ext-events/blob/537c03d0815f422ce2b347651185164d53abbd32/specification/beta/events/events.mdx) of the extension. Push and webhooks are outside this preview.

## Extend a method

A **cartridge** is a JSON manifest choosing phases and their ordered steps. Each step names a skill. A project can supply its own method without changing application code.

```sh
mw guide
mw guide --cartridge examples/accessibility/cartridge.json
mw guide field-check --cartridge examples/accessibility/cartridge.json
```

The [accessibility example](examples/accessibility/cartridge.json) keeps Discovery, omits Explore and adds a [field check](examples/accessibility/skills/field-check/SKILL.md). To add a phase, give it a unique ID and at least one step. Choose `"from":"built-in"` for `explore` or `discovery`. Choose `"from":"local"` for a sibling `skills/<name>/SKILL.md`. Use lowercase letters, numbers and internal hyphens. The skill header needs plain `name:` and `description:` lines. Review every instruction before selecting a cartridge. The catalog shows each method’s SHA-256.

Pass `--cartridge` to `mw discovery` or `mw mcp` to pin the selected steps in new readings. The manifest selects guidance. It cannot add executable server code, launch jobs, change store permissions or grant new tools. An omitted method leaves existing records readable. The built-in methods are [Explore](skills/explore/SKILL.md) and [Discovery](skills/discovery/SKILL.md).

### Extend Explore

The [gallery cartridge](examples/gallery/cartridge.json) adds [First touch](examples/gallery/skills/first-touch/SKILL.md) to Explore. It leaves Discovery on its own. For “Visitors read the sign but nobody touches the exhibit,” the extra method distinguishes understanding how to start from feeling free to go first.

```sh
mw guide --cartridge examples/gallery/cartridge.json
mw guide first-touch --cartridge examples/gallery/cartridge.json
```

A client can use the same selection through `mw mcp --read-only --cartridge examples/gallery/cartridge.json`. The named guide returns one method. An agent with no phase context reads `mw_guide({})` once, finds the phase containing the built-in Explore step, then reads the companion with `mw_guide({"name":"first-touch"})`. The agent applies the selected methods in order in the same conversation. It does not need to send the topic to the catalog. A project can replace the gallery step without editing the Explorer prompt.

## Recover a saved reading

Ask the collaborator to “Run Discovery on these notes, keep the visible replies for replay, and give me the reading ID.” The same project can resume the reading after the conversation or client is gone.

[Preserve a session through all four phases](CONTINUITY.md) with an explicit recording grant. Authorized writes are already archived in the active project. For a local project the file is `.madewell/local/work.sqlite`. For a shared Rivet project its own ledger holds the history. A shared project is visible to its permitted readers. Choose a private local project for a personal record. No automatic copy moves between stores.

| Material | What the archive can recover |
| --- | --- |
| Discovery | The selected sources and text hashes, order of receipt where recorded, context, pinned steps, drafts, revisions, rulings and any supplied visible replies. A later answer includes only its cited excerpt. |
| Explore inquiry or trace | Selected passages, source references and verification status, links, interpretations and the method identifiers available on the inquiry. An existing artifact’s surrounding text stays out of the passage. |
| Named artifact | That artifact as saved. Parent IDs remain references. |
| Exchange | Authorized visible text, the two speakers, phase changes, pinned methods, links, pauses, resumes and the final recorded state. |
| Delivery and Landing | The opening selection, methods, submissions, review, operator actions, observed outcome and attached evidence through the chosen revision of one delivery. |
| Unit, decision or agenda | The record history through the selected revision. New staged units identify the original reading revision. |

To preserve a requested visible assistant response, add `"reply":{"text":"…","by":"Guide"}` to `mw_review` or `mw_amend`. The text is stored atomically as a separate artifact linked to the draft revision. `by` is optional. Omission leaves the structured draft available. `responseCoverage` distinguishes `no_draft`, `structured_only`, `partial_replies` and `supplied_replies`. The server sees only submitted content and cannot reconstruct other turns.

Use `mw_list` to locate a saved ID and `mw_archive` with `{"id":"…","revision":3}` to read that revision. Omit `revision` for the current state. Through Executor the tool is `madewell.org.shared.mw_archive` when that connection is installed and its catalog refreshed. The standard read-only project role can export. Restricted collection grants retain their narrower recall path.

To make a portable copy, set `ARCHIVE` to a new private file, `READING` to the saved ID and `CASE` to a new directory outside the checkout. From the package directory, with the same project selected, use the CLI or save the MCP tool's `structuredContent` as JSON.

```sh
(umask 077 && set -C && mw archive "$READING" --project "$PROJECT" > "$ARCHIVE")
node examples/replay/replay.mjs prepare --archive "$ARCHIVE" --out "$CASE"
```

The exported JSON includes a checksum over the saved data. It can detect accidental changes. It cannot authenticate the author or prove that a record is complete. Only the selected evidence enters replay. Original visible replies remain available for comparison. Earlier projects without intake or output metadata retain their historical record. [Replay details](examples/replay/discovery/README.md#start-from-an-archive) explain the limits.

## Compare past conversations

The optional [conversation replay cartridge](examples/replay/skills/conversation-replay/SKILL.md) turns an existing Pi session or text transcript into a private evaluation case. Explore receives each user turn and its own preceding replies. A blind Discovery reading sees the whole attributed exchange as evidence. A different phase can use either mode.

```sh
mw guide conversation-replay --cartridge examples/replay/cartridge.json
node examples/replay/replay.mjs prepare --source "$SESSION" --out "$CASE" --phase explore
```

Preparation produces an inspectable case and local comparison with no inference. The [runner guide](examples/replay/skills/conversation-replay/references/running.md) covers recorded answers, fresh multi-model runs, budgets, partial results and review notes. The cartridge is optional. It changes no shared catalog, project record or live method.

For [participatory Discovery](examples/replay/discovery/README.md), use `--phase discovery --mode exchange`. First show only the selected material, then introduce later contributions in order. Review independent extraction, the value and timing of questions or silence, and integration separately.

For an Explore comparison inspect the [return study](examples/replay/explore-review.md). Set `--max-input-bytes` alongside `--max-calls` and `--max-output` to bound cumulative input. The optional `--stop-cost-usd` threshold stops subsequent requests when reported spend reaches it or a cost is unknown. A provider may supply estimates.

## Embed the application

The public API uses the same schemas, validation and transactions as both front ends.

```ts
import { Effect } from "effect"
import { run, sqlite } from "madewell"

const open = run("list", { state: "staged", sort: "priority" })
const page = await Effect.runPromise(open.pipe(Effect.provide(sqlite(process.cwd()))))
console.log(page.items)
```

The `Store` service accepts a local `Storage` with `read` and `change` or a `CommandStore` that dispatches a validated operation to its authoritative writer. A storage implementation must preserve atomic revision checks, history, event order and idempotency receipts. The included SQLite adapter is for local use. It provides no cross-machine synchronization.

## Data and trust

The first change initializes `.madewell/local/work.sqlite` in the selected project. Its private directory contains a Git ignore rule. Verify your own backup and sharing policies before storing sensitive notes. The database is plaintext. Use a local disk and a trusted directory. Keep it out of version control and shared sync folders. Reads do not create or migrate a database. A name in a note records attribution. The application does not authenticate that identity. This local mode has no multi-user access control, automated imports or shared write authority. A proposal’s scope and owner are editable while staged or deferred. Reopen it to change a promoted or dismissed choice.

For a source checkout, use `npm run check` for this package and `npm run build` before a focused test. Run `node --test test/discovery.test.ts test/v3.test.ts` for the work model, `node --test test/store.test.ts` for storage, or `node --test test/protocol.test.ts` for MCP. No credentials are needed.
