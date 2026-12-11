# Made Well

Made Well is an established, domain-agnostic, opinionated grammar for work. Josh has used and refined it manually for two years; the work now is to remove the copying, pasting and manual driving, not prove the grammar again. Its default outer composition is **brainstorm → discovery → delivery → landing**; delivery contains **ideation → planning → implementation → verification**. Every component is recursively composable, and anyone can supply and share plugin cartridges. Defaults may be extended, replaced or selected individually, including brainstorm alone.

Read [Settled foundation](FOUNDATION.md#settled-foundation-operationalize-the-established-grammar) for the governing product definition. Made Well does not require Rivet or a particular provider, model, harness or orchestration runtime. The ledger, commands and executable packs documented here describe this repository's implementation, not universal product dependencies. Read [OPERATIONS.md](OPERATIONS.md) for operating that implementation.

**Cloud-agent implementation handoff:** [v7/README.md](v7/README.md) packages the actionable plan, MCP/skills research, delegated-judgment policy and reorientation contract. It separates settled requirements from proposed implementation and explicit release gates; it is not a runtime delivery receipt.

**Brainstorm seed:** [brainstorm/README.md](brainstorm/README.md) supplies the approved 20-skill toolbox and effort recipes. Light is the free default. Authored deeper preparation uses a trusted host-injected access policy and is unavailable in the default stdio process; this is not billing or native host activation.

**Method-library content:** the complete [analysis](dossiers/method-library/ANALYSIS.md) and [cloud-agent handoff](dossiers/method-library/HANDOFF.md) extend v7 W2 with ordinary methods and shared guidance. Fifteen upstream packages, four Work references and Landing's historical-source reference are pinned unmodified under `skills/method-library/`; [provenance](skills/method-library/PROVENANCE.json) records the exact published source. [Source bindings](examples/method-library/README.md) map the eleven Discovery/Delivery defaults, standalone guides and separate outer Landing. Source publication and runtime integration do not establish complete behavioral or native-host acceptance.

**Workflow names and sequences are opinionated defaults, not fixed engine stages.** Effort is adjustable composition and depth; Ground and Rumen are spanning processes in the illustrated delivery default. The governing model is [Bedrock: composition, spanning processes and effort dials](FOUNDATION.md#bedrock-composition-spanning-processes-and-effort-dials). The installed commands and packs described below remain implementation facts, not proof that every part of that model is implemented.

## Local Brainstorm MCP server

The product adapter is TypeScript with Effect services, traced operations and scoped resource lifetimes. The official MCP SDK supplies the stdio protocol boundary. It uses the existing SQLite work ledger and atomic revision/receipt machinery, not a second conversation database or a worker runtime.

```sh
node src/mcp.ts --root /absolute/project --store /absolute/disposable/madewell.db
# Built distribution, from any working directory:
node /absolute/package/dist/mcp.mjs --root /absolute/project --store /absolute/disposable/madewell.db
```

`--root` grants the explicit material scope; `--store` deliberately selects the durable ledger. Use a disposable store for testing. Connecting is not consent to run work. No provider credentials, collector, Docker, hosted endpoint or installed service is needed. Do not point acceptance at a live store.

The Brainstorm tool catalog remains `catalog_brainstorm`, `capture_brainstorm`, `inspect_brainstorm`, `prepare_brainstorm` and `record_brainstorm`. The same server also exposes read-only `inspect_composition` and the nine explicit portable-work operations below, including optional cartridge checks. Tools return JSON text and structured content; refused operations return `isError:true` and the Made Well error envelope. Capture accepts a rough exact source, not a finished specification. Mutation requests carry a stable logical `requestId` and accountable `actor:{kind:"operator"|"agent",label}`; prepare/record additionally require the current work `revision` and `itemId`. Repeating an accepted logical request returns its saved receipt, including after restart; changed input under that ID conflicts. Keep the original ID after an uncertain response.

The narrow Brainstorm operations support the shipped Brainstorm selection. Their new capture visibly refuses a project `.madewell/config.json` rather than ignoring its custom bindings, compositions, arguments or constraints. Use the explicit portable-work operations below for durable custom configuration, or `inspect_composition`/the CLI for read-only resolution. Existing Brainstorm work continues from its saved pins. Local actor labels are attribution, not remote authentication.

An authorized stale prepare/record retains the exact rejected draft and revision-conflict receipt atomically without changing accepted work. Retry its original request ID/body to recover that refusal after reconnect; inspect the current work before deliberately resubmitting revised intent with a new ID. Malformed, cross-root and unavailable paid requests are not retained as authorized work. An old result can be retained as a rejected draft without becoming the latest accepted result.

Preparation pairs `brainstorm` with `ambitious-collaboration` by default. Optional `methods` selects additional shipped specialists rather than injecting the entire catalog into context. Optional `context` preserves this turn's exact user material separately from the original source and attributed method results. Absent effort resolves to `light`. The actual pinned `references/effort.md` supplies distinct Light/Focused/Deep work and stopping rules; the prepared `recipe` retains these instructions and their identity. Focused/Deep require current trusted host access, unavailable by default, never silently downgraded, purchased or simulated. Output-length preference is separate from effort. Prior user material, exact selected instructions and supporting material, identities, decisions and results are retained with the work. Later skill edits do not silently rewrite prepared material.

Record requires the prepared `handoffId` and a result object containing `artifact`, `sources`, `decisions`, `unknowns`, `alternatives`, `nextMove` and `performedEffort`, with optional `performedWork`. Report actual work, bounded by the prepared recipe; an authorized deeper preparation may retain honest partial/lower-preset work without pretending the deeper obligations were fulfilled. The record is attributed, not independent acceptance, task completion, task promotion or execution permission. The next preparation carries the conversation forward. The Brainstorm operations do not promote work. No operation executes commands or activates billing. Commercial activation, hosting and native Skills/Events support are not delivered here. Ordinary public skill use remains entitlement-free.

The runtime archive includes the ordinary skill bodies, supporting references/assets, source provenance and MIT notice, but excludes eval scenarios, reviews and development fixture implementations. `pack-design.json` remains design reference data, not a runnable configuration schema. Source snapshots retain their upstream bytes.

### Protocol compatibility and optional Skills

The SDK's `serveStdio(factory)` chooses the protocol era for each connection, including legacy initialize and modern discovery openings. Effect owns the wire lifetime and request scopes; a disposable SDK discovery probe does not end the connection. Continuity tools declare structured output schemas for work/revision identities, saved resources, selected packages, handoffs, attributed results and exact promotion selections. Natural artifacts and extensible method metadata remain open data; schemas do not confer independent acceptance.

Add `--skills` to opt into the official SDK 2.4.0 Beta Skills extension. It exposes only the twenty approved shipped Brainstorm packages, acquired once from complete provenance-checked runtime inventories, not project roots, proposed methods, evals or filesystem scripts. `skills/list` and `skills/get` return metadata/manifests; instruction and supporting bytes come from `resources/read`. Manifests use `digest:"sha256:…"`. The catalog is an immutable connection snapshot; disk changes require restart and integrity checks. Ordinary files and all fifteen tools remain available without Skills. Attachment is experimental SDK support, not native-host certification.

Catalog discovery, reading and activation are separate. The host must compare manifests and invalidate persisted content approval when bytes, digests, sizes, metadata or manifest membership change; nested skill activation needs separate consent. The server has no host approval store and never claims to grant tool, execution or publication authority from `allowed-tools` or a successful read. Resources use private, zero-TTL cache hints, never a shared user-work cache. Local tracing accepts only valid version-00 W3C `traceparent` identity from request `_meta`; baggage, tracestate and private parameters are not exported. Trace context does not activate remote telemetry. Events, Tasks, Apps UI, HTTP and webhooks are not implemented by this adapter.

The designated non-maker runs `npm run --silent smoke:mcp:product` for actual SDK stdio, persistence/recovery and packaged-product probes, and `npm run --silent smoke:mcp` for the independent read-only fixture control. Neither smoke implies named native-client compatibility. Inspector can probe the product boundary directly:

```sh
npm run --silent inspect:mcp -- node src/mcp.ts --root /absolute/project --store /absolute/disposable/madewell.db --method tools/list --format json
```

## Explicit portable-work handoffs

The same Effect/SDK stdio server provides `capture_work`, `inspect_work`, `prepare_work`, `exchange_work`, `check_work`, `record_work`, `preview_work`, `promote_work` and `replace_work`. These operations reuse the existing Store, never the runner. This is host-driven sequential continuity over recursively wired methods, not automatic execution, independent acceptance or an authenticated private-track orchestration service.

Optional [context and gate cartridges](examples/cartridges/README.md) declare `args.cartridge` v1 on ordinary method bindings. `prepare_work.materialIds` selects declared pinned package material; `check_work` evaluates proposed file content against the pending method's recorded constraints and retains allow/deny reasons in `portable.checks`, its `checks` resource, events and atomic retry receipts. A denial reports evidence; it blocks an external action only when an explicitly installed host/hook adapter honors it. The supplied gate wrapper exits nonzero on denial/error, but installs no hooks and reads supplied candidate snapshots, not unrelated writes. The same examples include local registry metadata (`mw cartridges --registry <file> --root <directory>`), a software pack, and a zero-domain-capability configuration. Existing bindings and managed effort/access remain unchanged.

Capture requires the usual exact `source`, `actor` and `requestId`, plus an explicit resolver `component` (for example `/discovery`, `/delivery` or `/landing`) and optional root-relative `config`/`override` files. It pins the resolved occurrence tree, selected ordinary instruction/supporting bytes and external contracts. Discovery and Delivery default to seven and four ordinary upstream methods respectively, with no copying into the caller's root required. Landing is a separate outer ordinary method returning Delta, Learned, Propagated and Tax, grounded in recovered first-party history. It does not ship, delete history, promote debt or award completion. Selected missing, changed or incomplete shipped packages fail visibly against their provenance; explicit project bindings still take precedence within the caller's grant. Brainstorm's unmodified default pair remains available through the resolver.

New durable captures and future replacements retain `SKILL.md`, files under `references/`, `assets/` and `scripts/`, and root `LICENSE`, `LICENSE.txt`, `LICENSE.md`, `NOTICE`, `NOTICE.txt` and `NOTICE.md` when present. Paths, original bytes and hashes survive preparation and restart even when the live package disappears. Saved selections recursively retain only those file manifests, marked `manifestScope:"retained-runtime"`; their original package/selection identities remain source provenance, not claims of intact loader snapshots. Excluded eval/review/development paths, sizes and hashes are not copied into new saved selections or handoffs. Historical receipts and handoffs are not rewritten. Script presence never authorizes execution; the approved shipped Brainstorm inventory and optional Skills catalog are unchanged.

Traversal remains deterministic and sequential. A handoff receives only its declared transitive predecessors, following earlier siblings, `$input` and each nested group's selected output child, which need not be its last child. Unrelated sibling results, turn contexts, exchanges and output-length preferences do not become its input. The root-authorized owner can still inspect the complete work history; actor labels are not authentication. Recognized Discovery contracts must form exactly their ordered predecessor prefix within that lineage. Independent repeated chains are supported; missing, duplicate or out-of-order ancestry within one chain, including a standalone later consumer without predecessors, is refused. No arbitrary graph joins or parallel executor is added. Retained files carry `encoding:"utf8"|"base64"`; decode that encoding before checking the original byte count/hash, including binary assets.

Prepare takes `itemId`, current `revision`, stable `requestId`, `actor`, optional exact `context`, `outputLength` and `effort`. It saves the next leaf's pinned recipe, scoped prior material and selected packages, without invoking a performer. Recover a pending handoff through inspect or retry; a new preparation cannot skip it. Record adds that `handoffId` and `result:{artifact,sources,decisions,unknowns,performedEffort,performedWork?,contribution?}`. Natural Markdown remains in `artifact`; structured Discovery contributions use existing contract 2 and conservation checks selected by declared output contract, not method names. Confirmation creates durable candidates without selecting them. Contract acceptance is explicitly not independent verification or task completion.

For an SDK host that needs private task/receipt/attempt/evidence joins and bounded active/wait/unknown timing, use the [private host observation helper](examples/host-observer/README.md). It validates actual portable receipt links and reconnect replays without changing execution, promotion or acceptance authority. Its allowlisted summary contains no raw private identities or source payloads.

### Saved questions and answers

`exchange_work` takes the mutation identity/revision/actor, pending `handoffId` and an `action`. The version-1 exchange is retained in `portable.exchanges` and the `exchanges` resource. Actions are `question` with `understanding` and `questions:[{id,text,owner:{kind,label}}]`; `answer` with `answers:[{questionId,text}]`; `confirm` with `understanding`; or held-exchange `resolve` with `reason` and the held answers. The handoff's preparing actor is its originator; the first question/confirmation binds its recipient. These labels establish local attribution, not authenticated customer identities.

Exact question identities, owners, answers and attributable messages survive restart. One actual sender batch answers all current questions owned by that sender and counts one answered turn; exact request replay counts zero. After three answered turns, the recipient may confirm; genuine unresolved questions instead hold for a specification defect, with the responsible sender and operator action retained. No fourth agent-only answer, replacement recipient or relabeled question resets the count. Only an explicit operator resolution can supply held answers, and the recipient must still confirm. This neither grants execution nor clears other blockers. Once an exchange starts, recording its result requires ready confirmation. Clear or historical handoffs need no invented questioning rounds. Successors receive completed exchanges only from their wired predecessors; same text in another work or sibling is not an answer alias.

### Declared depth and trusted access

Ordinary skill frontmatter is unchanged. A binding may supply `args.effortRecipes:{version:1,default:"light",variants:{light:{instructions,stopping,evidence},"inspect-seam":{instructions,stopping,evidence}}}` and optionally `args.effort`. All three recipe fields are nonblank strings. A JSON-string declaration preserves its original formatting; object declarations retain their JSON data and exact instruction strings. The handoff's versioned `recipe` pins requested/bound/effective choice, method/occurrence/source identity, declaration and instruction bytes, concrete work, stopping rule, evidence obligation and digest. A method without a declaration gains no inferred Focused/Deep ladder. Landing supplies only its authored Light return.

The eleven shipped canonical Discovery/Delivery leaf defaults bind their published Light/Focused/Deep recipes through a versioned, inventory-validated adapter. Focused includes the authored Light obligations; Deep also includes Focused. Their exact ordinary body remains available alongside the selected recipe and its source return/stopping/evidence obligations. This does not upgrade every child when a guide or enclosing composition changes effort. An explicit project override, even one named like a canonical method, needs its own `args.effortRecipes`; arbitrary Markdown is never interpreted as a managed recipe declaration. Implementation's additional checkpoints/recovery work must already be in its fixed brief, and Landing gains no deeper variant. Existing captured work keeps its original pinned bindings; deliberately select a compatible future update to adopt new bindings rather than rewriting history.

Canonical handoff recipes identify their adapter as `method-library:effort/1@<upstream-revision>`. Like the shipped Brainstorm presets, this saved adapter permits an honestly reported lower `performedEffort` with actual work and limitations retained separately from requested/effective effort. Recording such a partial neither downgrades the prepared recipe nor grants acceptance, a refund or new authority. Copied project declarations do not inherit this known ordering. When updating future work on a pre-adapter composition, already-attempted canonical defaults keep their exact old Light-only bindings; never-attempted defaults can adopt the new recipes. Explicit changes to attempted methods, their governing effort or enclosing contracts/wiring remain refused.

For effort that changes children, schema-version-1 configuration may declare `efforts:{"/delivery/ideation":{default:"light",selected:"compare",variants:{light:{composition,bindings},compare:{composition,bindings}}}}`. Each `composition` uses the existing recursive component/wiring schema and must preserve that occurrence's ID and external input/output contracts. Each optional `bindings` map uses absolute occurrence addresses inside that subtree and ordinary skill paths relative to the declaring configuration. The chosen variant replaces the whole subtree and its method bindings at the same or lower precedence; compatible explicit higher-layer bindings still win, and obsolete higher-layer addresses fail instead of being ignored. Unselected packages are not read. Light must be authored and is the default; arbitrary non-Light names are protected, not a new universal ladder. Unknown choices, incompatible contracts, hidden constraints and out-of-subtree bindings fail visibly.

Use the existing project/import/explicit-override layering to choose a variant before capture, or `replace_work` for a never-prepared future subtree. Conflicting equal-precedence effort declarations need an explicit higher-layer choice. Structural replacements apply first, then selected expansions parent before child. Inspection's optional `effort` array retains `declaration` as a recursively key-sorted JSON string of the complete declared object, including inactive variants and exact string values, together with origin, requested/effective selection, declaration digest and expansion identity. Parse `declaration` to recover its full JSON data; it is not an object-valued output field and does not preserve configuration-file whitespace. `declarationDigest` is SHA-256 of the retained string's UTF-8 bytes. The selection identity also binds the actual resolved children and package identities. Capture pins that expansion. Preparation then visits those actual children sequentially using their declared wiring, without running any method. Each leaf recipe retains applicable ancestor expansions, and its authorization digest covers them. An attempted child freezes its governing expansion/declaration; later choices cannot rewrite prepared work or accepted receipts. A new effort at preparation is a depth choice for that pinned leaf, not permission to silently reshape the tree.

All non-Light managed recipes or ancestor expansions require a trusted synchronous `ManagedEffortAccess` Effect service decision at preparation. Embedding hosts inject the policy with Effect, never a public tool argument, actor label, repository file or CLI paid switch. A grant is bound to root, selected Store path, work revision, occurrence, method/source identity and recipe digest, with necessary provenance but no credential. A cosmetic Light request cannot erase a protected nested binding or ancestor expansion. Default stdio denies protected work. Exact accepted-request recovery precedes a new policy decision; reading and recording that already-prepared work remain available if access later changes, while genuinely new protected preparation rechecks current access. This local saved-boundary rule is not a cancellation/refund, tenant identity, metering or billing policy. No charge or purchase occurs.

Preview takes `itemId` and a nonempty distinct `ids` array. It shows exactly those candidates, their revisions and prerequisite consequences. Promote additionally requires parent `revision`, `requestId`, `actor` and `candidateRevisions` keyed by the exact selected numeric IDs. It never adds prerequisites or dispatches work: selected tasks stay external even when executable installation defaults exist. Delivery is selected for each task, not inferred from promotion or split into phase-shaped candidates.

Replace takes the mutation fields, a `reason` and optional explicit `config`/`override`. Before any preparation it permits compatible structural replacement; afterward it permits compatible never-prepared future methods or subtrees while attempted occurrences, their governing effort declarations/expansions and enclosing contracts/wiring remain immutable. Historical packages, handoffs and results remain saved. Scoped resources are `madewell://work/items/{itemId}/{kind}`, with `kind` exactly `source`, `selection`, `packages`, `handoffs`, `results`, `exchanges`, `checks` or `refusals`. They read retained material, never fetch current filesystem content. The `refusals` resource returns `{itemId,refusals:[{seq,at,data}]}` in event order, containing only that item's saved `portable-refused` events; each `data` retains its original `{requestId,operation,input,error}`. It lets an authorized reconnecting client recover the complete rejected draft using only the item identity, without replacing the accepted result. New saved authorized refusals also return the complete validated input in `context.draft`. Historical errors, events and receipts remain unchanged; their original `data.input` supplies the draft even when their error has no draft field. Mutations are revision/receipt guarded; refused authorized drafts are retained without partial domain writes. Original receipt recovery survives target pruning; a fresh request cannot recreate missing work. Actor labels are local attribution, not authentication.

## Inspect portable compositions and local skills

The product MCP tool `inspect_composition` inspects the portable grammar before capture, without opening or creating the work Store, running a method or launching a worker. It accepts only optional `component`, `config` and `override` strings; the root is always the server's explicit startup grant. Omitted selection uses the existing project/default resolution; explicit configuration and overrides resolve within that grant. No work item, request receipt, provider credentials or repository registration is required. `mw cartridges --inspect --root /absolute/project` exposes the same read-only resolver through the CLI.

Inspection returns live selected instructions, origins, contracts, arguments and complete source manifests. These manifests can include eval/review/development metadata inside the explicitly selected package; they are not the narrower retained-runtime handoff payload. Unselected package bodies and neighboring files are not granted. Reading a script's source metadata never authorizes running it, and resolver completeness is not activation or independent acceptance. Saved-work resources continue to return their retained pins rather than live inspection data.

```sh
mw cartridges --inspect --root /absolute/project
mw cartridges --inspect --root /absolute/project --component /discovery
mw cartridges --inspect --root /absolute/project --component /brainstorm
mw cartridges --inspect --root /absolute/project --config selected.json --override experiment.json
```

The JSON result is `{schemaVersion:1,identity,complete,root,diagnostics}`. `complete` means every method in this selected inventory is available, **not** that any work ran or was accepted. The full default includes brainstorm → discovery → delivery → landing, with seven Discovery methods and four Delivery responsibilities. Brainstorm retains its shipped entrypoint/`ambitious-collaboration` pairing and Light default; Landing resolves its separate ordinary method. A missing explicit selection still remains unavailable rather than becoming an empty success. Invalid or unreadable selected material exits nonzero with a structured error.

Each component reports its address, purpose, input/output contract identities, origin, content identity, effective constraints and either ordered children or a selected method. Default Discovery/Delivery methods carry `kind:"skill"` and a `bindingOrigin` containing their pinned upstream revision. `confirm` remains the Discovery occurrence name and retains the established output contract; the legacy execution pack's internal job remains `discover`. Historical builtin definitions remain readable and never acquire execution authority from this integration. Work, Discovery and Delivery entry guides ship as standalone ordinary packages; they are not enclosing bindings that hide the seven/four children or mandatory extra context.

### Bind an ordinary skill without changing its format

Supply a normal Agent Skill directory with `SKILL.md` and any supporting files. The standard YAML frontmatter, instruction text, licenses and supporting files remain unchanged. Made Well bindings live separately in optional `.madewell/config.json`:

```json
{
  "schemaVersion": 1,
  "bindings": {
    "/brainstorm": {
      "skill": "./skills/brainstorm",
      "input": "madewell.material.v1",
      "output": "madewell.material.v1"
    }
  }
}
```

Here the example skill is `.madewell/skills/brainstorm`, relative to the declaring configuration. Skills elsewhere inside the explicitly granted root may be referenced without duplication. `--config` selects a different project configuration; `--override` adds a final configuration. Both paths resolve relative to `--root`; imported configurations and skill references resolve relative to their declaring file. Without configuration, inspection uses shipped defaults and writes nothing. It never searches parent directories or the network.

A selected skill reports exact full `SKILL.md` text, parsed frontmatter and a sorted manifest of normalized relative paths, byte sizes and SHA-256 hashes, plus an identity incorporating its origin. Supporting-file bodies are not dumped into inspection output. The source service `readSkillFile(root,snapshot,path)` permits on-demand reads only through the retained manifest and refuses package content drift as `portable_stale`; a fresh inspection explicitly selects new bytes. Snapshots are local data, not persisted work records or restart receipts. Same-name skills from different origins have different identities.

Scripts, `allowed-tools`, links to other skills and arbitrary instruction text grant no authority and execute nothing during loading. Paths must stay inside the root and package grants; symlinks and special files are refused. Secure directory traversal currently requires Linux descriptor paths or the corresponding macOS facility; unsupported hosts fail closed. Runtime compatibility beyond exercised hosts is not implied by ordinary skill-format compatibility.

### Compose, replace and layer explicitly

Portable configuration v1 accepts only `schemaVersion`, `uses`, `composition`, `replacements`, `bindings` and `constraints`. Unknown fields (including effort variants, commands or JSON Schema definitions) fail visibly. Input/output contracts in this increment are **nominal identity strings matched exactly**, not proof of semantic compatibility or general JSON Schema validation. A binding declares `{skill,input,output,args?}` and must match its component. Obtain the existing contract identities from inspection before overriding a default method.

`composition` selects a complete tree. A component has `{id,purpose,input,output,children?,wiring?}`. IDs contain lowercase ASCII letters, digits and hyphens, starting with a letter. The root address is `/` regardless of root ID; descendants use occurrence addresses such as `/delivery/planning`. IDs need only be unique among siblings, so the same skill or local ID can occur in separate branches. A leaf needs an explicit binding or an unchanged shipped default occurrence; its name alone does not supply a method.

A group has nonempty ordered children and explicit `wiring:{inputs:{childId:source},output:childId}`. Each input source is `$input` or an earlier sibling ID whose output contract matches the child's input. The selected output child's contract must match the group's output. Empty groups, cycles, forward/unknown references and contract mismatches are refused. These are data compositions, not new concurrent execution capabilities.

`replacements` maps an existing occurrence address to a replacement component with the same ID and external contracts. For example, this replaces the missing brainstorm leaf with two nested occurrences; bind the two new leaves separately:

```json
{
  "schemaVersion": 1,
  "replacements": {
    "/brainstorm": {
      "id": "brainstorm", "purpose": "Explore and challenge possibilities",
      "input": "madewell.material.v1", "output": "madewell.material.v1",
      "children": [
        { "id": "explore", "purpose": "Explore possibilities", "input": "madewell.material.v1", "output": "madewell.material.v1" },
        { "id": "challenge", "purpose": "Challenge possibilities", "input": "madewell.material.v1", "output": "madewell.material.v1" }
      ],
      "wiring": { "inputs": { "explore": "$input", "challenge": "explore" }, "output": "challenge" }
    }
  }
}
```

`uses` explicitly imports local configuration files. Imports have lower precedence than their importer; sibling imports at the same depth compete. Defaults are followed by shared imports, project configuration and the explicit override. Resolve the effective base composition and each replacement choice across all layers before applying replacements, parents before children. A higher binding replaces only its addressed method, not neighboring methods or the entire tree. Binding a group replaces that subtree with the selected method; simultaneous explicit bindings or nonempty constraints hidden beneath it are errors. An explicit replacement tree never acquires a builtin method merely from reusing its address or name.

Equal-precedence competing methods, compositions or replacements require an explicit higher-layer choice, never filesystem order or concatenated instructions. `constraints` maps addresses to scalar key/value obligations with retained origins; enclosing obligations follow subtree selection. Contradictory constraints are errors even at different precedence. Cyclic imports are refused; shared reuse alone is not a cycle. Explicit unreadable overrides never silently fall back to defaults.

The portable inspection schema is separate from executable `Pack` and per-item settings. Existing `cartridges --check`, `--update`, `builtin:grammar`, historical pins, runner restrictions and completion evidence retain their previous meaning. Inspection flags cannot be mixed with another action. The product MCP path provides non-executing capture/prepare/exchange/record, declared depth and exact external-only candidate selection; commercial activation, native Skills/Events, hosting, installation and package publication remain separate gates.

## General work

All commands print JSON. Failures carry `code`, `message`, factual `context`, optional `cause` and `next` commands. Select state with MW_STORE or MW_HOME; prescriptions are needed only for scheduled agent work.

```sh
mw start --objective 'Prepare the workshop brief' --source-file notes.txt
mw discover --source-file notes.txt
mw status
mw context 1
mw settings
mw progress 1 --input-file progress.json
mw block 1 --input-file blocker.json
mw unblock 1 --input-file resolution.json
mw complete 1 --input-file completion.json
mw answer 1 'The recorded answer' --cause implementation
mw stats --dir /absolute/telemetry
```

`start` records open external work by default. `discover` pins GENERAL_DISCOVERY, retaining the seven discovery obligations and no delivery nodes. `builtin:grammar` resolves made-well-autonomy-lab version 2 with execution/discovery/acceptance/handoff contract 2 and four neutral delivery nodes. Historical version-1 pins remain readable and never gain a default executor. `laneOf(undefined)` is inert. A selected candidate inherits exact parent source, detail, conditions, settings and relevant linked answers; no delivery pack means no runner wake. Candidates name optional nonblank kind and conditions plus distinct earlier 1-based after positions. Invalid dependency locations are refused, never filtered. Publication is atomic with its organ receipts and candidate IDs.

`mw answer <id> <text...> [--cause implementation|test|pre-existing]` answers an item that waits on you: an agent's open questions, a failed check (with --cause), or, at a checkpoint, what should change. Positional answers have no request key. The optional keyed `--input-file <file>` form supplies requestId, revision, text and optional cause instead of positional text; giving both forms is a usage error. The result is `{item,next}`, with the runner wake result in next.

`mw stats [--dir <directory>]` reads the `.jsonl` telemetry files from --dir or MW_TELEMETRY: per host and store, items created, completed and held; lead time, NQ, calls, tokens, refusals and rule-break flags. It returns `{dir,files,lines,...metrics,next}` and needs no work store or worker.

New Item schemaVersion 2 contains exact title/objective/source, optional free-text kind, relationships, outputs, timestamps, execution `{mode:'external'|'cartridge',owner}`, pinned settings, conditions `[{id,text}]`, conditionHash, progress `{remaining,nextAction,owner}`, blockers and optional completion. Conditions default to A1=objective; IDs are unique and nonblank. Default progress is the objective, Carry out the recorded work, operator. Statuses are candidate/open/queued/running/waiting-quota/waiting-prerequisite/held/paused/discovered/completed/dropped. New items have no location/base/change/delivery fields.

Every lifecycle input has `{requestId,revision,actor:{kind:'operator'|'agent',label}}`. Progress adds `{progress:{remaining,nextAction,owner,conditions?}}`; conditions change only on quiescent external work. Block adds `{blocker:{id,reason,owner,nextAction}}`. Unblock adds `{blockerId,resolution}` and releases only that active named blocker. Complete adds `{result,files?,evidence:[{conditionId,detail,refs:[]}]}`. Evidence covers every current condition exactly once. Terminal targets, stale revisions, duplicate active blockers and resolved/unknown blocker IDs are refused. Drop changes only its target. Prerequisites release on completed, never dropped.

CLI creation keys are optional: no key creates new work even for identical source. Keyed CLI and HTTP operations share operator_requests; recursively sorted validated operation/target/input forms the fingerprint. Replay returns the original outcome before resolving defaults or pack files and survives pruning. Conflicting reuse returns request_id_conflict. Stale revisions return revision_conflict. Receipts, event and Item commit under one BEGIN IMMEDIATE; runner writes use the same boundary. A return arriving during a block is saved pending and consumed after unblock without another producer call.

Completion is `{kind:'recorded'|'automated'|'legacy',result,files,conditionHash,evidence,acceptedBy,at}`. Recorded completion is an attributed assertion, only on quiescent external work with no blocker/hold/pending invocation and all prerequisites completed. Automated completion requires an independent later acceptance invocation, current conditionHash and producer output hash. Schema validity and exit status alone cannot complete work. Legacy success retains provenance and acceptance coverage unavailable. Changing conditions invalidates earlier acceptance while retaining history.

## Settings and surfaces

`mw settings [--input-file file]` and GET/POST `/api/v1/settings` share the singleton settings row. A write is `{requestId,revision,settings}`; initial revision is `0`. WorkSettings is `{autonomy,discoveryPack,deliveryPack,alert,inputs,destinations,conventions,rumen}`. Defaults are checkpoints, GENERAL_DISCOVERY, null delivery, null alert and empty arrays. Omitted fields keep values; null/empty clears them. Explicit settings override the inherited discovery snapshot, which overrides installation values. Creation pins full packs and resolved values; later defaults do not change existing work. Binding/alert paths are absolute; only explicit file arguments resolve against caller cwd. Alert is `{run,cwd}`; inputs are `{id,path,kind:'file'|'dir'|'exec',jobs?}`; destinations are `{id,path}`. Rumen guidance has id/kind/text/jobs.

### Software security fence and gate

Automated software work that adds or changes an endpoint, API, MCP server, database access, sign-in, webhook, credential, port or role must use the security delivery configuration (or a custom pack preserving its requirements). General/external work keeps its existing completion contract; this is not a software pipeline imposed on all work.

[`securitySettings(agentCore)`](examples/security-delivery/settings.ts) supplies an execution-2 delivery pack, job-scoped directory inputs, Rumen pointers and conventions. The only standards source is [agent-core secure-build](https://github.com/jcbbge/agent-core-public/tree/main/primitives/skills/secure-build); the gate follows [security-audit change mode](https://github.com/jcbbge/agent-core-public/tree/main/primitives/skills/security-audit). No standards text is copied here. Generate a settings write from a source checkout with `node examples/security-delivery/settings.ts /absolute/agent-core`; review its revision and merge it with the intended installation's alert and other bindings before submitting through `mw settings --input-file`. Generation alone changes no store. It requires this source checkout and its dependencies; it does not install a service or activate a packed runtime.

Each task reads current skill files into a pointer/hash catalog. Ideation and planning record touched surfaces and evidence; the accepted plan fixes applicability for both private makers. Rumen accounts for the laws and standards, and each phase additionally accounts for every selected catalog rule. The test architect, never the implementer, authors a command or evidenced N/A/UNKNOWN entry for every applicable Measure line and audit checklist entry. Made Well executes those commands against the produced result, retaining commands, output, exit status and the change-mode report. PASS requires exit zero **and** structured measurement evidence, not an author's claimed verdict. FAIL, UNKNOWN, missing/duplicate coverage and changed source identities block automated completion. N/A remains an attributable independent judgment, not mechanically proven applicability. Conditions always need executed checks. Source changes during a task hold it for fresh grounding; the next task loads the new bytes without a settings edit. Unrecognized source format fails closed rather than silently dropping obligations.

An empty surface inventory requires explicit `security:not-applicable` evidence; only the task's ordinary condition checks then run. No model judgment, production deployment security, or semantic correctness of an authored check is proven by the pack. Check commands are trusted extensions, not sandboxed plugins; provision running-candidate inputs explicitly and keep secrets out of command output. Historical/custom packs and recorded external completions are not silently upgraded or relabelled as security-audited.

Reproduce the disposable-store/scripted-worker evidence with `node --test test/security-delivery.test.ts`. Set `MW_SECURITY_AGENT_CORE=/absolute/agent-core` to bind temporary copies of the actual skills: the authenticated loopback endpoint probe executes, all other unmeasured production requirements remain UNKNOWN and completion stays blocked. The negative control removes authentication and records FAIL; text-only work completes with N/A. The freshness case edits only the disposable copy, never agent-core itself.

`mw init` returns a usage error naming settings/migrate and writes nothing. No workspace options or registration picker remain. `mw configure-work <id> --input-file file` takes the common lifecycle fields plus `{reason,execution,settings?,conditions?}`. It requires quiescence, refuses uncertain execution, clears only legacy_execution, records original state, and retains blockers/dependencies/cleanup. External needs an owner; cartridge needs an execution-2 pack, pinned settings and no pending cleanup. Successful historical work cannot be reopened.

POST `/api/v1/items` captures input; mode discovery/delivery selects the configured pack. GET `/api/v1/items/{id}` and `mw context` share bounded context and evidence links. POST `/api/v1/items/{id}/progress|block|unblock|complete|configure-work|resolve-execution`, `/answers`, `/start` and `/drop` share engine boundaries. HTTP request IDs use 16–128 ASCII identifier characters. Exact Host/Origin, same-origin CSRF, fatal UTF-8, body bounds and stale-state refusal remain. Browser drafts persist exact fields, original revisions and immutable pending bodies/IDs before sending. Uncertain retries send the same body; conflict review precedes a fresh request. GET `/api/v1/openapi.json` advertises shapes. `/api/v1/session` supplies CSRF credentials. `/api/v1/items/{id}/otlp` exports only actual saved finished evidence.

## Execution-2 cartridges

A runnable pack requires `runtime:'functions'` and `contracts.execution:'2'`. A leaf declares exactly one agent (profile/duty) or trusted run command, object output schema, replay safe/explicit, writes destination IDs, optional check, and onFailure. Default failure target is hold. Groups declare sequence/parallel; nested parallel is refused. Main track is flattened top-level sequence with sequence children inline and each parallel group one position. Parallel child track keys are `<groupJob>#<zero-based child index>`; children have private scratch, NQ, answers, facts, attempts and outputs. Parent composition waits for every child. No job name has built-in behavior. Prescriptions supply optional per-job overrides and validate scheduled agents only; account/model selections stay configured.

Optional completion is `{resultJob,acceptanceJob}`: distinct leaves, acceptance later and explicitly receiving the result. It returns `{acceptance:{verdict:'passed'|'failed',conditionHash,evidence}}`. Without completion the flow returns open external work awaiting recorded acceptance. Every node still owes Ground/Rumen and successor preparation. Check commands run in scratch with `{input,output}` on stdin and saved outcomes.

onFailure `{target:'hold'|leafJob,maxCorrections?}` targets only a same-track leaf at or before failure. A leaf target requires integer maxCorrections 1–3; hold forbids it. Group/later/unknown/cross-track targets fail cartridges_invalid with locations. A rewind range includes every child of intervening groups; any replay explicit leaf makes the range invalid. A main leaf after a parallel group may rewind before that group, clearing all child tracks. Writing leaves require explicit replay and always hold.

Schema, check, file-result and failed-acceptance returns are leaf failures. Harness errors, quotas, interruption and execution uncertainty never rewind. One transaction records function-failed and function-rewound, moves rewound output bytes to append-only flow.superseded, truncates the active prefix, sets rework cause function-check, and increments flow.corrections[`<track>:<failingJob>`]. Superseded preparations are inactive when their source hash differs. Calls, attempts, context facts and saved answers remain. Sibling tracks are untouched. Counters survive restart and are distinct from delivery corrections. Failed saved returns are rechecked, never reinvoked. At the limit, function_corrections_exhausted includes track/job/target/maxCorrections/corrections/reason/invocation and points to trace/retry. `mw retry` grants exactly one new attempt without resetting the count. Definitions through the highest accepted, superseded or attempted position stay frozen across pack updates.

Before launch save invocation ID, node/input hash and replay policy. Saved returns are consumed. Missing returns rerun only safe leaves; explicit leaves hold execution_uncertain. Resolve with `{requestId,revision,actor,invocation,action:'replay'|'external',reason,authorizeReplay?}`. Replay needs true and grants one linked attempt. External forbids authorizeReplay and keeps evidence/blockers without acceptance. Retry/go/answer/unblock cannot release this hold. Quota swaps and eval cannot bypass it.

Every invocation runs in acquired/released scratch under the store. MW_ITEM/MW_JOB/MW_INVOCATION/MW_SCRATCH identify it. Process groups stop on every exit path; evidence is saved before cleanup. Packets carry only granted bindings and declared received outputs. Read-only fingerprints cover scratch and declared input material. Destinations are absolute existing nonoverlapping directories outside transient store roots, granted only through item settings. Files use `{destination,path,sha256,bytes}`; relative normalized paths, lowercase SHA-256 and safe byte count are required. Refuse traversal, symlink components, root escapes and nonregular files; open without following links and compare bytes/hash before acceptance and completion. Never copy/delete destination files. Views show observations only.

## Supported migration exports

src/migration.ts exports `previewMigration(): Effect<MigrationPreview,MadeWellError,Store>`, `applyMigration({token,writersStopped,actor}): Effect<MigrationReceipt,MadeWellError,Store|MigrationControl>`, `migrationStatus(): Effect<MigrationStatus,MadeWellError,Store>` and `assertWritable(): Effect<void,MadeWellError,Store>`, each Effect.fn named mw plus its function name. MigrationControl is a Context.Service with `afterBoundary(boundary,context): Effect<void,MadeWellError>`; MigrationControlNoop is its no-op Layer. CLI uses the same export with the no-op layer, never a worker. Independent verification injects the service in-process with `Layer.mergeAll(storeLayer(path),Layer.succeed(MigrationControl,{afterBoundary}))`; no environment or CLI fault switch exists.

`mw migrate --preview | --apply <token> --writers-stopped | --status` prints the corresponding export's value. Preview/status use read-only Store. Preview `{version:1,required,token,registry:{path,present,sha256,bytes,diagnostics},items:[{id,revision,disposition}],runner,cutoverRequired:true}` reads only registry bytes and raw item documents; it never dereferences registered directories. Token includes presence/bytes, ordered raw documents and settings/schema identity. Diagnostics retain malformed/duplicate entries.

The migrations table journals id/token/phase/doc/started/updated. Snapshot doc holds base64/hash/size registry, raw items, dispositions, diagnostics, attestation and receipt. Transactions progress snapshot-saved → items-saved → registry-removed → complete. Items and migration events commit together. Only the exact snapshotted regular projects.json beside the Store is unlinked; its directory is fsynced. Missing is resumable; symlink, changed/reappeared bytes refuse migration_conflict. Historical commands never run, directories remain, QA/artifacts/history stay exact. Legacy success becomes completed with provenance; unfinished software/pre-execution-2 work holds legacy_execution. Missing packs never gain defaults.

Boundary callbacks run after each durable commit: snapshot-saved, items-saved, registry-unlinked, registry-removed, complete. registry-unlinked fires after unlink+fsync and before recording removal, with durablePhase items-saved, including when resume finds it missing. Context contains migrationId/token/durablePhase/registryPresent/registrySha256/itemIds. Callback failure or interruption propagates unchanged and leaves the journal resumable.

Apply first checks writersStopped true, before any Store method or registry read; refusal migration_attestation_missing writes nothing. Then unchanged claimRunner exclusive acquires ownership; a live/concurrent owner refuses store_locked without writes or release. After acquisition, ensuring releases on every exit. Same-token complete returns its saved deep-equal receipt with no callback. Matching unfinished journal resumes; different token refuses migration_in_progress. No journal with no required work refuses migration_not_required; a stale token refuses migration_token_stale with given/current and next preview.

Post-claim refusals and saved-receipt reuse permit only unchanged ownership bookkeeping: runner row upsert/delete; at most one runner-lost on the prior claim's item (0 when absent), runner-started (runner-reloaded is permitted, but impossible for an exclusive live claim), runner-stopped. Events append as an exact unfiltered suffix. AUTOINCREMENT necessarily advances only sqlite_sequence row events to the last appended sequence; no other counter is added/removed/changed. All item/domain/QA/settings/schema/journal/receipt/registry/file state stays identical. Missing-attestation/live-owner refusals preserve even all counters/events. Never modify ownership methods, add a second lock, suppress events or reset counters.

Receipt `{version:1,migrationId,token,phase:'complete',registry:{path,sha256,bytes,alreadyMissing},items:[{id,revisionBefore,revisionAfter,disposition}],diagnostics,attestation:{writersStopped:true,actor,at},startedAt,completedAt}` is saved in the complete journal. Status returns `{version:1,required,registry:{path,present},journal:null|{migrationId,token,phase,startedAt,updatedAt},receipt}`. Ordinary mutators and runQueue first assertWritable: unfinished journal refuses migration_in_progress; required cutover refuses migration_required; reads remain available. Keeping older writers stopped is an operational precondition.

## Evidence and verification

QA anchors by workItem and case/run IDs; deprecated storage columns carry no authority or advertised location. Manual verdicts, revision pins, clear-note history, receipts, retests, associations and prune retention remain distinct from automated work completion. Context facts inherit only through explicit ancestry and audience/private track.

Trace lenses, telemetry and OTLP key by Store/item/invocation and retain work lacking a location. Exports include results, saved file observations and exact historical artifact bytes through the shared descriptor decoder; no reconstruction or remote fetch. Eval requires compatible execution-2 safe nodes and actual inputs in fresh scratch; side effects require separate authority and isolated destinations. Unknown internals remain unavailable.

Makers do not run checks. Made Well runs `npm run bundle`, affected regression/acceptance selections and relevant `npm run typecheck`, then owns candidate delivery. Source changes alone do not prove checks, rendered keyboard/layout acceptance, live activation or installed registry removal.

<details>
<summary>Historical guidance and evidence before the general ledger cutover (superseded; not execution authority)</summary>

# Made Well

Made Well is a work OS: **capture raw input → generate tasks → complete tasks**. A durable notebook and to-do list, independent of domain, team, framework, provider and model. Each task runs its own configured input/output functions. NQ governs agent handoffs; the same saved record holds answers, outputs, recovery and execution evidence.

The software-delivery pack remains the installation default for compatibility. It is one configuration, not the definition of Made Well. Use a **function pack** below for a single operation, non-software work or a different composition; it needs no Git repository and adds no implicit planning, testing or shipping steps.

New operators and agents: start with [OPERATIONS.md](OPERATIONS.md) for setup, execution modes, recovery and source ownership; [AGENTS.md](AGENTS.md) is the agent entrypoint.

## Ground, Rumen and preparation travel with the task

New work carries three mandatory producer obligations in the console-owned `organPreparation` field of every accepted function output: **Ground** cites actual relevant material and findings; **Rumen** accounts for the selected project rules; **preparation** supplies a usable brief and required references for every next consumer. The engine checks the contract, retains its receipts with the work, and rechecks required material before the receiver executes. Workers can be replaced without copying context between them. See the [output contract and reference syntax](dossiers/2026-10-31-ground-rumen.md).

Project gates remain mechanical fences; conventions remain judgment constraints. Optional `rumen` guidance in the existing project registration uses `{id, kind: "judge" | "sign" | "lexicon", text, jobs?}` for judgment, taste and vocabulary. A worker's rule accounting cannot award itself a passing fence. Software verification retains gate identity, actual command, matched files and execution-stage fingerprints, including explicit not-applicable evidence. Terminal function delivery executes compatible unscoped fences; a glob or `{files}` fence without a verified change set is explicitly unavailable and prevents completion.

The work and discovery views show Ground, Rumen and next-step preparation by configured step, with task-owned evidence links. An accepted earlier phase cannot mark future phases ready. Historical records without the contract show unknown organ evidence; they are not rewritten as successes. Source identity, readiness at a recorded boundary, independent acceptance and present resource availability are distinct facts.

## Install

Requires Node 24.15 or later. Build the checkout of the revision you intend to operate:

```sh
npm ci
npm run bundle
node dist/mw.mjs cartridges --check builtin:grammar
```

The [operating guide](OPERATIONS.md) covers source setup and a plain-copy packed runtime with no global CLI installation or cross-project runtime links. Its `mw` examples use a shell function pointing at the selected binary. Installing a GitHub default branch is not a substitute for choosing this delivered revision.

### Dependency security evidence (2026-12-02)

The lockfile updates only transitive development dependency `ws` from 8.22.0 to
8.23.1 within its parents' existing ranges. The official
[GHSA-37g9-w4hg-h9qr / CVE-2026-140009](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)
is High (CVSS 3.1: 7.5): a connected malicious WebSocket peer can flood Ping
frames while not reading automatic Pong responses, exhausting process memory.
Affected ranges are `<5.2.8`, `>=6.0.0 <6.2.7`, `>=7.0.0 <7.5.14` and
`>=8.0.0 <8.23.0`; fixes start at 5.2.8, 6.2.7, 7.5.14 and 8.23.0 respectively.
No exploit payload was run.

The locked paths are Inspector → ink → ws and Switch → pi-ai → Google GenAI / OpenAI
→ ws. These are development dependencies: ink's devtools and the provider SDKs
contain WebSocket client paths, so stdio use alone is not a blanket exemption.
The audit does not establish that these optional paths were activated or that an
attacker-controlled peer was reachable. The product MCP entrypoint uses stdio;
the HTTP API uses Node HTTP, not ws. Production-only installation excludes ws.

On Linux x86_64, Node 26.13.1 / npm 10.9.10, clean `npm ci` before this update
reported one High finding; production-only audit reported zero. After the update,
clean `npm ci` and `npm ci --ignore-scripts` plus full and production-only audits
reported zero vulnerabilities. Scoped build, type, reader/composition, HTTP,
Switch and MCP source/built/actual-pack checks cover this dependency update, not
the full product acceptance suite. `cross-spawn` remains 7.1.2; `koffi` remains
pinned at 3.4.0. The prior macOS 27.2 arm64 safe-reader evidence belongs to
revision `ec7e9b1d6fde6377f26f8e7c288fd1f9f6eec8fc`; this development-only JavaScript
dependency update was not rerun on a Mac and does not change the native reader.

### macOS local MCP installation

Install Git and a supported Node.js with npm on the Mac where your MCP host will
launch the server. The [official Node installer](https://nodejs.org/en/download)
is sufficient; full Xcode and Homebrew are not required for the prebuilt runtime.
If Git is missing, Apple's `xcode-select --install` installs the Command Line
Tools. The product requires Node ≥24.15; the included Inspector additionally
requires `^22.23.4 || ^24.22.1 || >=26.12.1`. Node 26.13.0 was exercised on Apple
Silicon. Intel macOS has not been executed.

Keep the installation beside your projects, with a separate material root and
private persistent data directory. After cloning this repository at the revision
you intend to use, run `npm ci --ignore-scripts` and `npm run bundle` in its
directory. Keep `node_modules` and the shipped skill files with `dist`: the macOS
safe reader uses Koffi's matching optional prebuilt binary, not `/dev/fd` child
paths, shell commands, a compiler or a pathname fallback. Do not omit optional
dependencies. A missing matching binary must be fixed at installation rather
than bypassing the reader's no-symlink protections.

Configure your host for **local stdio**, using the absolute Node executable from
`command -v node` and absolute arguments:
`/path/to/madewell/dist/mcp.mjs --root /path/to/material --store /path/to/private-data/madewell.db`.
The root must already exist; keep it and the store path stable across restarts.
GUI apps may not inherit your terminal's PATH, and JSON configuration does not
expand `$HOME` or `~`. The host normally starts the process. This is not a native
client certification, an npm registry release or an always-on service.

## Use

Put your notes in, from any project. That is the whole act:

```sh
mw discover --source-file notes.md        # or: mw start --objective "<one line>" --source "<your words>"
```

With the default software pack, Made Well discovers the work in the notes and pauses for you to choose what to deliver. Each promoted piece goes through ideation, planning, implementation and verification, then pauses before shipping. Software delivery targets the branch checked out when its base is captured; choose the intended branch before work starts. After verification, Made Well advances that branch and runs the registered ship command, or pushes to its upstream when no ship command is configured. A configured ship command owns any required push. With neither command nor upstream, shipment means local delivery. Work-giving commands start a runner unless `MW_AUTORUN=0`; explicit foreground operation is covered in the operating guide.

How involved you are is yours to choose, per project (`mw init --autonomy <level>`) or per run (`--autonomy` on `discover` and `start`):

| Level | Made Well stops |
|---|---|
| `checkpoints` (default) | after discovery, and before each item ships |
| `steps` | at the checkpoints, and between the phases of delivery |
| `full` | no routine checkpoints; the responsible agent resolves questions within NQ, with a hold for a spec defect after three answered turns |

Start with checkpoints; choose fewer stops as you become comfortable. Explicit project or run settings are preserved. `mw init --autonomy full` opts a project into hands-off delivery.

At a stop, `mw go <id>` carries on and `mw answer <id> "<what should change>"` steers. Something the machine cannot do itself (a credential, a failing ship command) holds the item at any level, with the exact command that unblocks it.

Tell it the rules your repo's work follows that no linter catches, and every plan is held to them with a check that proves it:

```sh
mw init --conventions '["Colours and spacing come from the design tokens in src/tokens.css"]'
```

Let your own agent watch: `mw next` says what needs you now, `mw status` and `mw show <id>` say where everything is, and `mw ui` shows it all live. Every command prints JSON, and every answer and error lists the `next` commands.

Questions and answers stay on the durable record and travel to later handoffs. Exact repeats reuse their saved answers automatically. For reworded questions, intake or the originator references the saved answer by id; Made Well validates the reference, inserts that answer verbatim, and remembers the new wording. The operator is not asked to settle the same question again. Implementation and test-design exchanges remain separate so neither maker sees the other's work.

## Cartridges

Made Well is a console with cartridges plugged in. The console keeps the durable work record, NQ, saved answers, holds, card swaps and traces. A pack declares ordered discovery and delivery cartridges. Each cartridge contains nodes: agent calls, trusted commands, or groups composing child nodes. Functions can be added, removed, replaced and nested without changing the console.

### Open function packs

Save this as `pack.json` for an implementation-only agent:

```json
{
  "name": "one-task",
  "version": "1",
  "runtime": "functions",
  "discovery": [],
  "delivery": [{
    "cartridge": "work",
    "steps": [{
      "job": "implement",
      "profile": "implementer",
      "duty": "Carry out only the authorized task and report the result.",
      "access": "make",
      "output": {"type": "object", "required": ["result"], "properties": {"result": {"type": "string"}}}
    }]
  }]
}
```

```sh
mw cartridges --check pack.json
mw init --cartridges pack.json          # register for this workspace
mw start --objective "<done means>" --source "<authorized task>"
mw start --cartridges other.json --objective "<done means>" --source "<task>"
mw cartridges --item 1                 # inspect the run's pinned configuration
mw cartridges --update revised.json --item 1
```

- **Composition:** zero, one or many nodes; no reserved stage names. `children` nests nodes, executed depth-first in order; a group returns its children's outputs keyed by job. Job identities must be unique. Empty flows complete with zero work, not a verification or shipping claim.
- **Input:** `{item: {id, title, objective, source}, args, received}`. Set `args` for configuration, `receives` for earlier outputs (default: previous node; groups: direct children), and optional `input` schema. Agent packets include this under `function` along with the effective node and pack. Profile/duty/task/tier/access/budget configure agent execution; every agent handoff still uses NQ.
- **Command nodes:** replace profile/duty with `run`, e.g. `"run": "python3 transform.py"`. JSON input arrives on stdin. Return a JSON object on stdout, exit zero, and send logs/intermediate values to stderr. Outputs must match `output`. Contracts support type, properties, required, items, enum and anyOf. A returned string `blocked` holds the task. Commands run with the host's permissions: install only trusted code, do not put credentials in arguments/logs, and make side effects retry-safe. An interrupted, unaccepted call can run again; accepted calls do not.
- **Discovery:** configure any capture/generation nodes; the last returns `{"items":[{"title":"…","objective":"…","text":"…"}]}`. Candidates inherit delivery configuration. Checkpoints wait for promotion; full autonomy queues them. Empty discovery produces no tasks. `steps` pauses between cartridges; function completion has no implicit merge/deploy step or final shipping checkpoint.
- **Updates:** project files are reread for new runs. Existing runs pin their pack. `--update` validates and records a replacement, applied at the next saved node boundary. Accepted and attempted/in-flight nodes stay unchanged and in place. Updating a parent group must preserve its already executed children. Completed runs require a new run. The live display shows requested/applied/rejected updates.
- **Evidence:** every command/group and agent call records arguments, output, timing, logs and failures. Only emitted locals are visible; arbitrary process memory and private model internals are not. Token usage is unknown when not reported. Completion means configured contracts passed, not an independent assertion of real-world correctness. Specify verification appropriate to the task.

This is explicit configuration loading and boundary replacement inspired by pi.dev, not pi API compatibility, a package installer, an extension sandbox or automatic upgrades.

### Configuring delivery packs

New work defaults to external execution. Configure a delivery pack to supply ideation, planning, implementation and independent verification methods:

```sh
mw cartridges builtin:grammar | jq .pack > pack.json
$EDITOR pack.json
mw cartridges --check pack.json
mw settings --input-file settings.json   # pin deliveryPack in the settings request
```

Execution-2 packs define their discovery and delivery nodes explicitly; job names carry no behavior. Execution-2 packs keep independent production and acceptance tracks; any external result or side effect is declared by the cartridge's destinations and covered by the item's authority. `mw cartridges --check pack.json` reports contract problems before anything runs.

### Installed grammar onboarding

The installed `mw` includes the prescribed grammar; no lab files or exported pack are needed, including from an unrelated working directory:

```sh
mw cartridges --check builtin:grammar
mw init --cartridges builtin:grammar
mw cartridges
mw discover --source-file notes.txt
```

`builtin:grammar` is the selection alias for `made-well-autonomy-lab` version `1.3`, with discovery, acceptance and handoff contracts `1`, seven discovery obligations and four delivery cartridges. The version reconciles the existing deployed content; the name remains unchanged. This is opt-in, not a new default.

Init, project inspection, explicit cartridge checks/updates, discover/start overrides and browser submissions share selection resolution. Init stores the symbolic selector literally; relative JSON file selections still become absolute paths and use existing validation. Omitted init selection preserves registration; `mw init --cartridges default` removes it and restores the default software pack. Other commands interpret `default` as a file name. Unknown `builtin:` selectors return actionable `cartridges_invalid` errors.

New work pins the complete resolved pack. Existing item inspection (`mw cartridges --item <id>`) takes precedence over project configuration, including legacy items without a pin, which retain software behavior. Changing project selection never rewrites historical pins. `--update builtin:grammar --item <id>` resolves the selector but still obeys existing function-pack-only boundary-update restrictions; it does not authorize a software-pack live update. Valid file-based function-pack updates retain their existing behavior. Browser project reads report the configured selector, file or default; saved request replay returns its original receipt without resolving changed registration again.

### Optional decision cartridge

The [three-legged rubric](dossiers/2026-10-24-three-legged-rubric.md) is the default: agents judge DX, UX and AX through their 3×3 matrices, and settled decisions must pass at least two legs. No external inference is needed.

An optional entry in prescriptions selects a registered advisory renderer:

```json
{
  "decisionModel": {
    "enabled": true,
    "provider": "<registered decision provider>",
    "options": {}
  }
}
```

No provider is registered by the CLI today. Hosts can supply named `DecisionProvider` functions through the engine's `decisionProviders` registry, following `src/decision.ts`: bounded request and options in, an Effect returning a schema-checked result out. Guidance is supplied at ideation/planning and NQ originator boundaries, never at maker execution or verification. The console records the chosen path in `decision-resolution` events and reuses it on redrive. Absence, `enabled: false`, malformed settings, unknown providers, failures, invalid results and a five-second timeout all fall back to the normal in-process rubric. Providers cannot grant authority, extend NQ or bypass holds. The structured operator-hold UX remains deferred.

## Watch a run

**`mw ui`** serves the work display at `/` (also `/runs`) and prints its address. It starts with plain-language status, what needs attention and the task's configured steps. Open **Activity & technical details** for calls, timing, runner/heartbeat, exact failures, configuration, inputs, outputs and logs. Read projections never retry or steer work; the versioned operator API below separately accepts explicit submissions and answers. Unknown usage is not zero. The [design system](DESIGN.md) pairs locally served Plex Sans with Plex Mono system messages and derives spacing from the primary line height.

The earlier Gazette remains at `/gazette`, and the detailed console at `/console` shows:

- how much has shipped, and what needs you, with the questions asked and the exact command to run;
- every item's pipeline (ideate, challenge, plan, implement and checks side by side, verify, ship) with what is happening now and who owes the next move;
- what each running agent is doing, read from its live output: the files it reads, the commands it runs, what it says;
- a timeline of every agent call and Made Well step, and where the agent time and tokens go by job: NQ intake, originator answers, the job itself;
- for any item: its idea, plan, checks and their results, the diff, every NQ question and answer, and every call with its packet, answer, transcript and trace.

The console only reads the store, so it is safe beside a running `mw run`. `mw replay` writes the same console as one page with the whole record inside it, to read or share with no server.

- From another computer: `ssh -L 4747:localhost:4747 <machine>`, then open the same address.
- In an Amp orb: expose the supervised UI service through its portal; add the exact returned portal origin to `MW_UI_ORIGINS` and restart the UI service before using the versioned API.
- `mw ui --host 0.0.0.0` serves your network. This is not multi-tenant authentication: restrict network access to the operator and explicitly allow the UI origin.

**`mw watch`** gives the same view in a terminal (tmux, Ghostty, any SSH session), redrawn every second. When a program reads it, it streams every event as one JSON line instead, so any agent can follow a run with `mw watch --since <seq>`.

### Context and operator input contract (v1)

`mw context <id>` returns the same compact projection as `GET /api/v1/items/<id>` **without a server**. It includes objective/source, state/current node, a saved-state revision, recent questions/answers, evidence links and next actions with owner, authority, reason, structured inputs and preconditions. Read-only `show`/`trace`/`status` actions belong to the observer; answers and other mutations remain the operator's. Full records and AX traces are linked, not nested. Source previews stop at 8,000 characters; recent conversation previews stop at 20 messages, 2,000 characters each and 12,000 characters total. Truncation is explicit; conversation and raw evidence remain available. These limits do not alter capture, packets or saved answers.

HTTP evidence links remain unchanged; `evidence.cli` additionally names `{record:"mw show <id>",trace:"mw trace <id> --lens ax",context:"mw context <id>"}` and `observation.command` names `mw context <id>`. A headless agent can follow the evidence without starting a server or deriving commands from URLs.

Discovery is `GET /api/v1`; `GET /api/v1/openapi.json` describes **only the new operations** in OpenAPI 3.1.1. The CLI manual embeds that same context schema. OpenAPI is an operation contract, not telemetry. Legacy CLI output and `/api/model`, `/api/item`, `/api/trace`, etc. are unchanged.

| Operation | Contract |
|---|---|
| `GET /api/v1/session` | `{apiVersion:"1",csrfToken,header:"X-MW-CSRF",maxBodyBytes:65536}`; token rotates on UI restart |
| `GET /api/v1/projects` | `{apiVersion:"1",projects:[{workspace,autonomy,pack}]}`; includes registered projects even without existing work |
| `POST /api/v1/items` | `{requestId,workspace,objective,source,title?}`; uses the selected registered project's existing pack/autonomy, starts one delivery task, never guesses a shell command or chat intent |
| `GET /api/v1/items/<id>` | Shared context projection; use `answer.allowed`, `answer.causeRequired`, `answer.causes` and `answer.reason` to offer/explain answering |
| `POST /api/v1/items/<id>/answers` | `{requestId,revision,text,cause?}`; cause is `implementation`, `test` or `pre-existing` only where advertised; engine `answer` retains NQ and hold rules |
| `GET /api/v1/items/<id>/conversation?after=<event-seq>` | `{apiVersion:"1",item,revision,messages:[{id,at,role,kind,text,event}],nextAfter,hasMore}`; absent `after` begins with the exact source, up to 50 messages/page, then saved questions/answers; no invented bot reply |
| `GET /api/v1/items/<id>/otlp` | OTLP/HTTP JSON `ExportTraceServiceRequest` (`resourceSpans`), described below |

For writes send **`Content-Type: application/json`** (optional `charset=utf-8`), **`X-MW-CSRF: <session.csrfToken>`**, and **`Origin: <exact UI origin>`** (browsers supply Origin). No Content-Encoding. Unknown body fields are rejected. Request IDs are 16–128 ASCII letters, digits, `_` or `-`; `crypto.randomUUID()` works. Limits: whole UTF-8 JSON body 65,536 bytes; source/answer 32,768 Unicode code points; objective 2,000; optional title 300; workspace 4,096. JSON Schema character limits count Unicode code points, not UTF-16 units. Text must contain non-whitespace; accepted text is never trimmed. The answer's item ID belongs in the path, **not the body**: fill the null text/requestId slots in a context HTTP action's `inputs` and POST it to that action's `href`.

Success is `{apiVersion:"1",accepted:true,requestId,receipt:{item,revision,event,replayed},context,warnings}`: 201 for a new submission, 200 for an answer or replay. The receipt records acceptance, **not task completion**. State changes, exact text and the receipt commit atomically in the existing SQLite store. Reuse the **same request ID and same input** after an uncertain network result, including after UI restart; refresh the CSRF token if necessary. A changed payload under the same ID is 409 `request_id_conflict`. A new answer with an old revision is 409 `stale_revision`; refresh context, review the question, retain the draft and create a new request only after review. Observational heartbeat events alone do not change the item revision. Receipts survive pruning: replay may return `context:null` for a removed item, but never recreates it. A runner-wake failure returns accepted input with a warning; it does not invite a new submission.

Errors are RFC9457 **`application/problem+json`** with `type`, `title`, `status`, `detail`, `instance`, plus `code`, `reason`, factual `context`, current `task` when permitted, legacy `next` commands and `recovery.preserveDraft:true`. Preserve draft/focus and errors until acceptance is known. The UI owns local draft recovery; the server does not save unaccepted drafts. `not_answerable` retains actionable engine alternatives; `cause_required` requires selecting an advertised cause. An existing engine no-op on repeated checkpoint text returns 409 `answer_not_applied`, never a false receipt.

**Security assumptions:** this is a local, single-operator process, not a public service or an authentication system. Loopback UI origins are accepted by default. `MW_UI_ORIGINS` is a comma-separated list of exact trusted HTTP(S) origins (no paths), for example a trusted Amp portal origin. Host is allowlisted; Origin, CSRF token and Fetch Metadata are checked; requests have a 10-second body deadline and bounded bytes. Forwarded host/protocol headers grant no trust, and CORS is not enabled. Proxy identity/access control stays at the proxy. Do not expose the UI to untrusted network users; anyone with local process/network access is within the local operator trust boundary. Observing agents still must not submit or answer on the operator's behalf.

**OTLP scope:** the export endpoint uses the actual `resourceSpans → scopeSpans → spans` wire shape, 32/16-character hex IDs, numeric enums, decimal nanosecond timestamp strings, and typed `stringValue`/`intValue`/`doubleValue` attributes. It exports saved finished invocations with bounded identifier metadata and known positive usage counts, not raw prompts/arguments/logs, exception bodies or tool events. Source precision is milliseconds. IDs are stable when reopening the same store path; moving the store changes the trace namespace. Spans are INTERNAL roots, not invented timed parents. Running/lost/interrupted or invalid-time records remain on the native trace; an empty export does not mean no work. This is neither full OTel SDK instrumentation nor collector delivery, logs/metrics export or access to model internals. The current Amp external-worker bridge exposes dispatch/result and heartbeat, **not Amp tool-by-tool streams**; no surface invents that missing evidence.

### Three lenses, one trace

`mw trace <id>` is the read-only light switch: **done / not done**, needs you or not, the next action, and recorded proof (delivery, checks, candidates or hold). It defaults to **UX / 30,000 ft**, with no raw harness stream.

- `mw trace <id> --lens dx`: **DX / 15,000 ft** — lane and stage, NQ and independent maker tracks, cards and budgets, calls and refusals, quota, runner ownership/loss, verification, flags and live diagnostics.
- `mw trace <id> --lens ax`: **AX / 0 ft** — the work → round/job → invocation → tool tree, original inputs, outputs, stream fragments, tool starts/results, heartbeat and parse/schema evidence. Invocation ids distinguish interrupted attempts from their redrives.
- The same JSON is available at `/api/trace/<id>?lens=ux|dx|ax` on `mw ui`. Replay embeds the AX record, and exports retain interrupted fragments in `item.json` alongside the existing completed-call folders. No renderer is required; these are headless projections, not a browser redesign.

Agent calls (including repairs), prepare, gates/checks, ship and alerts append live evidence to the **existing event store**, before returning. The transient `live/` files are still convenient tails; they are no longer the only copy of in-flight output. A killed runner leaves its invocation and captured fragments readable as **lost**, never as a successful returned call. Old calls retain their original record; missing historical live evidence is not invented.

Signals are evidence, not automatic correction. A five-second heartbeat observes **60 seconds without output**, **120 seconds without a reported tool result** (including an outstanding-tool signal), three consecutive identical tool inputs or output lines, repeated NQ question sets, JSON-looking stream parse failures, and unusual duration. Duration uses three times the median of at least three prior returned invocations of the same item/job/kind, with a 30-second floor; before that it uses one minute for intake/repair and three minutes otherwise. These are explicit heuristics, not proof that work is useless. Returning output/results clears the corresponding live signal. Existing budgets, NQ, holds, retries and shipping decisions are unchanged; ship/alert commands gain observation, not a new timeout.

Hosts can pass an optional `TraceRenderer` to `serve`, or call `renderTrace` over `lensOf` (`src/trace.ts`). Missing/invalid renderers, failure, non-JSON output and a five-second timeout fall back to the JSON lens. Renderers do not own state or get an engine control API. Discovery records dropped candidate positions and missing fields; a nonzero alert exit is explicitly a notification failure, never “sent.”

Everything is recorded by default in Made Well's home (`~/.local/share/madewell`):

- the store holds every item, event and agent call in full;
- `live/` holds the output of each step while it runs;
- `spans.jsonl` traces every engine step (`MW_DEBUG=0` turns it off).

**Updates reach a running `mw run` by themselves.** Reinstall Made Well and the runner notices its build changed: it finishes the steps in flight, starts nothing new, and replaces itself with the new build in the same process, keeping its pid and the runner claim. `kill -HUP <pid>` does the same on demand. Nothing is stopped or restarted by hand.

To collect telemetry from every machine, set `MW_TELEMETRY` to a directory you sync or collect (the same one everywhere, or one per machine). Each machine then appends every event, every agent call in full, and every engine span to its own file there, each line stamped with the Made Well build that wrote it and each call with its harness's version. `mw stats` reads those files together. Set `MW_TELEMETRY_LEVEL=metrics` to keep your repo's content out: prompts, answers, raw streams, errors and messages are written as their lengths, and `mw stats` reads the same numbers.

[FOUNDATION.md](FOUNDATION.md) is the operator's law and governs everything here.

## Manual QA backend (v1)

Manual QA is durable evidence **on existing work**, not another task scheduler or automated acceptance gate. Select an existing `workItem` from `mw status`; `workspace` must exactly match that item's workspace. A capture/manual-QA task is a valid anchor for historical instructions with no original delivery. The checkout need not exist or be Git, and QA never registers a project or creates work implicitly. Authorized execution roles may author instructions and append technical/historical evidence; observing agents remain read-only.

**Browser use:** run `mw ui`, then open **Manual QA**. Cases are authored through the existing CLI/API below; start a review with pinned instructions and the tested environment/version, or resume a saved run. Review cases, record explicit manual verdicts, edit autosaved notes, and download whole-run or follow-up exports as Markdown or JSON. Stale edits retain your draft and require loading and explicitly reviewing the saved record before a new submission; uncertain requests retry with the same saved body and request ID. **Locally saved drafts** offers recovery and download on that browser, not cross-device synchronization.

**Local operator declaration, not authentication:** only `qa-verdict` / the verdicts POST accepts an explicit `enteredBy.kind:"operator"` and `attestation:"operator-manual-verdict"`. A local process can lie about its identity; CSRF and origin checks do not prove a human performed a check. Imported checkmarks, technical results, actor labels and `claimedVerifier` never set manual status. States are exactly **`untested`, `passed`, `failed`, `needs-refinement`**. No actual Arc or browser result is asserted by this backend delivery.

### Commands and HTTP

All writes read a JSON file of at most **65,536 UTF-8 bytes**, fatally reject invalid UTF-8/JSON, and require a caller-chosen `requestId` matching `^[A-Za-z0-9_-]{16,128}$`. No IDs are generated on retry. `mw` describes every file body and uses the same output schemas as OpenAPI. Path IDs do not belong in bodies. All objects, including nested actors/references/version variants, reject excess fields; strings preserve exact whitespace and Unicode.

| CLI | HTTP under `/api/v1/qa` |
|---|---|
| `mw qa-case-create --input-file case.json` | `POST /cases` |
| `mw qa-case-revise <caseId> --input-file revision.json` | `POST /cases/{caseId}/revisions` |
| `mw qa-cases [--workspace <exact>] [--work-item <id>] [--q <text>] [--area <text>] [--after <id>] [--limit <n>]` | `GET /cases` |
| `mw qa-case <caseId> [--revision <n>]` | `GET /cases/{caseId}?revision=N` |
| `mw qa-run-start --input-file run.json` | `POST /runs` |
| `mw qa-runs [--workspace <exact>] [--work-item <id>] [--case-id <id>] [--after <id>] [--limit <n>]` | `GET /runs` |
| `mw qa-run <runId>` | `GET /runs/{runId}`; resume is just a read |
| `mw qa-observe <runId> <caseId> --input-file observation.json` | `POST /runs/{runId}/cases/{caseId}/observations` |
| `mw qa-verdict <runId> <caseId> --input-file verdict.json` | `POST /runs/{runId}/cases/{caseId}/verdicts` |
| `mw qa-observations <runId> [--case-id <id>] [--after <observationId>] [--limit <n>]` | `GET /runs/{runId}/observations` |
| `mw qa-export <runId> [--selection all\|follow-ups] [--format json\|markdown]` | `GET /runs/{runId}/export?selection=all&format=json` |
| `mw qa-link <runId> <caseId> --input-file link.json` | `POST /runs/{runId}/cases/{caseId}/links` |

HTTP query names are `workspace`, `workItem`, `q`, `area`, `caseId`, `after`, `limit` as applicable; unknown/repeated parameters and non-integer or unsafe IDs are refused. Filters combine with AND. `q` is a case-insensitive **literal** substring of latest title/area/change (SQL wildcard characters have no special meaning); area/workspace are exact. Lists return `{apiVersion:"1",items,nextAfter,hasMore}` in ascending ID order; after defaults to 0, limit to 50 (maximum 100), and `nextAfter:null` means no further page. Collection GETs are not writes. QA uses the existing Host/Origin protection for reads and exact Origin/Host, CSRF, Fetch Metadata, content type/encoding, byte limit and 10-second deadline for every POST. No QA operation wakes workers or alters Item revisions, state, verification or software acceptance.

Discovery advertises `qaCases` and `qaRuns`. Item context's `evidence.qaCases` and `evidence.qaRuns` link to these lists filtered by `workItem`. QA problems use the existing RFC9457 envelope with `code:"qa_request"`, `{status,reason,facts}` in context and actionable `next` commands; task context is null, never an unrelated Item selected from a case/run ID. Missing anchors retain `item_not_found`; unreadable CLI files retain `source_unreadable`.

### Exact write bodies

The following is **labelled fixture data**, not a claim about an application. Replace work item/workspace with an existing matching anchor before submitting. `case.json`:

```json
{
  "requestId": "fixture-case-create-001",
  "workItem": 5,
  "workspace": "/fixture/project",
  "enteredBy": {"kind": "agent", "label": "implementer"},
  "instructions": {
    "title": "Fixture: reopen a saved draft",
    "area": "Drafts",
    "change": "Draft text persists after reload",
    "sourceRefs": [{"label": "Labelled fixture, not Arc evidence", "ref": "fixture:qa/draft"}],
    "prerequisites": "Use the fixture application",
    "testData": "Draft = hello",
    "actions": ["Enter hello in the draft field", "Reload the fixture page"],
    "expected": "The draft field still contains hello"
  }
}
```

`revision.json` contains `{requestId,revision,enteredBy,instructions}`. `revision` is the expected current case revision (initially 1); `instructions` is a **complete replacement** with the same fields above, never a patch. Case identity/anchor/workspace never change; every historical revision remains readable.

`run.json` pins explicit revisions in the chosen order (1–100 distinct cases, all in the same workspace):

```json
{"requestId":"fixture-run-start-001","workItem":5,"workspace":"/fixture/project","enteredBy":{"kind":"operator","label":"operator"},"application":"Fixture application","environment":"Local labelled fixture","version":{"kind":"unknown"},"cases":[{"caseId":1,"caseRevision":1}]}
```

Version is **explicitly** `{kind:"unknown"}` or `{kind:"known",value,source:{label,ref}}`. It is never inferred from a branch or checkout. Run metadata and selection are immutable; correcting environment/version means a new run. Every new entry begins at `entryRevision:0`, `status:"untested"`, even when selecting a previously passed revision. Old runs keep pinned instructions and results when a case changes, with `outdated:true` and `currentCaseRevision` in the run view. A case alone has no global pass.

`observation.json` records evidence without declaring a manual verdict:

```json
{"requestId":"fixture-observe-001","revision":0,"kind":"historical","enteredBy":{"kind":"agent","label":"implementer"},"claimedVerifier":{"kind":"operator","label":"operator named in source"},"observedAt":null,"actual":"Source checklist says checked; no fresh execution witnessed","reproduction":"","notes":"Transcribed as historical evidence only","evidence":[{"label":"Fixture checklist","ref":"fixture:qa/old-checklist"}],"reportedResult":"passed"}
```

Allowed kinds are `note`, `technical`, `historical`. `reportedResult` is a state or null; `note` requires null. At least one nonblank actual/reproduction/notes field, evidence ref or reported result is required, except that `kind:"note"`, positive expected `revision` and exactly `notes:""` allow clearing notes without other content. All fields remain required; omitted/null notes, otherwise empty revision-0 notes, empty technical/historical observations and whitespace-only notes without other content remain invalid. A positive expected revision is not proof of existing evidence: the Store's existing lookup, pin and CAS checks remain authoritative, including `stale_revision` against an untouched entry at revision 0. Any prior observation can establish the positive counter; no prior note is required. An accepted clear appends an exact-empty note and increments that entry's counter, retaining old notes and the manual verdict/status; it never deletes history. Ordinary replay/conflict rules apply, and a fresh ID/current revision appends another clear normally. `claimedVerifier` and valid RFC3339 `observedAt` may be null and remain separate from entrant/server time. Do not send verdict/attestation fields here.

`verdict.json` is a **deliberate submit**, never autosave or a conversion from historical/technical evidence:

```json
{"requestId":"fixture-verdict-001","revision":1,"enteredBy":{"kind":"operator","label":"operator"},"attestation":"operator-manual-verdict","verdict":"passed","actual":"In this labelled fixture run, hello remained after reload","reproduction":"Entered hello, then reloaded","notes":"Fixture declaration; not evidence about Arc","evidence":[]}
```

For passed/failed/needs-refinement, actual must be nonblank. Resetting to untested allows empty text and appends a verdict; it never deletes history. The server assigns `kind:"manual-verdict"`, `claimedVerifier=enteredBy`, `observedAt=at`, `reportedResult:null`. Do not supply those server-owned fields. Actors are `{kind:"operator"|"agent"|"import",label}`. References are opaque `{label,ref}` text, not fetched or hosted, and not automatically safe links or authority. Limits: actor/ref labels, title, area and known version 300 code points; ref/workspace 4,096; application/environment 2,000; instructions change/expected/prerequisites/testData and observation actual/reproduction/notes 8,000; ordered actions 1–100 nonblank strings of at most 2,000; references 0–50. Required labels/title/area/change/expected and known version are nonblank. IDs/counters are safe integers.

### Receipts, conflicts, history and downstream seams

Every accepted write returns exactly `{apiVersion:"1",accepted:true,requestId,receipt:{operation,resource,id,caseId,revision,event,at,replayed},links:{read,workItem}}`. Operations are `createCase`, `reviseCase`, `startRun`, `observeCase`, `recordVerdict`, `linkObservation`. Resource is case/run/run-entry; id is case ID or run ID; caseId is nonnull only for run-entry. Revision is the new case/entry counter, 0 for run creation, or the **unchanged** current entry counter for a link. Event is the owning `qa-*` event sequence. No mutable view is embedded; refresh `links.read` (the existing run GET for a link), then the export for associations. New case/run creates return HTTP 201; other writes and all accepted replays return 200.

Both instruction revisions and **every** observation/verdict use CAS. Entry counters increment for notes too, independently per run/case. The latest manual-verdict alone sets status. Canonical key order is irrelevant to retry identity, but string bytes and array order matter. Same request ID/input replays the original receipt after restart; changed input/target/operation is 409 `request_id_conflict`. A stale request saves its exact rejected draft in one `qa-conflict` event and a permanent 409 receipt, including expected/actual revision, `conflictEvent`, read link and refresh command. Replaying that ID always returns the original conflict; it never later applies. Invalid/security requests are not saved as QA evidence. Domain rows, accepted event and receipt commit together; trace attempts may survive interruption without implying acceptance.

Downstream UI clients must keep an origin-local immutable pending body/ID plus newer unsent edits, serialize notes per entry, retry uncertain outcomes with the same ID/body, and clear pending content only after confirmed acceptance and refresh. The current editable note must honor a latest note with `notes:""`, never fall back to older nonempty text; browser clearing/reload behavior requires independent acceptance, not merely this backend contract. Polling never overwrites dirty input. A 409 retains both local text and server conflict evidence and requires explicit review/new ID/current revision, never silent rebasing. Case revisions and verdicts are explicit submissions. CSRF renewal must not change payload identity.

Run reads expose pinned `title`, `area`, `entryRevision`, `status`, `currentCaseRevision`, `outdated`, `latestVerdictId`, `instructionsHref` and `observationsHref`. `qaSnapshot(runId)` from `src/qa.ts` remains unchanged: `{schemaVersion:1,run,entries:[{caseId,caseRevision,instructions:CaseRevision,entryRevision,status,observations}]}` with complete exact text, pinned run order and ascending observation IDs in one SQLite read snapshot. The additive export reuses this projection and enriches it **inside the same read transaction**, not by composing independent reads. Existing `mw export` forensic files, replay and OTLP remain unchanged.

QA history/receipts have no deletion/TTL in this delivery. Ordinary prune retains all case/run anchors, their events/calls and managed item/export files, reporting **retained by manual QA history**. Store-level protection is rechecked under the write lock before the CLI's files-first deletion callback. A newly protected selection fails 409 `retention_changed` before any file deletion; rerun selection. This costs retained space. External evidence refs are not managed attachments.

### Complete follow-up exports

`qaExport(runId, query = {})` and both transports use the exported `QaExportQuery` / `QaExportResult` schemas. Defaults are `selection=all`, `format=json`. Only `selection` and `format` are accepted on export GET; POST links accepts no query parameters. All successes are HTTP 200 `application/json` and CLI JSON, including Markdown:

```text
{apiVersion:"1",format:"json",data:QaExportDocument}
{apiVersion:"1",format:"markdown",markdown:string}
QaExportDocument = {schemaVersion:1,selection:"all"|"follow-ups",externalEvidence:"unavailable-reference-only",run:QaRun,entries:QaExportEntry[]}
QaExportEntry = {caseId,caseRevision,case:QaCase,instructions:QaCaseRevision,entryRevision,status,currentCaseRevision,outdated,latestVerdictId,observations:QaObservation[],links:QaLinkView[],conflicts:QaConflict[]}
```

`all` includes untouched and notes-only entries. `follow-ups` includes exactly **current manual** failed/needs-refinement entries; an old failure now passed/reset or a historical/technical reported failure alone is excluded. Empty entries are valid. The original immutable run and all its ordered pins remain complete even when entries is a subset. Every selected entry retains its complete observation history in ID order, pinned instructions, exact strings, entrant/claimed verifier, historical/server timestamps and manual versus reported result. The case's current revision/outdated flag and latest manual verdict ID are read consistently.

Links include outgoing associations and incoming retest associations once each, sorted by event; prior runs' observation trees are not recursively copied. Conflicts include this run/case's rejected observe/verdict/link drafts plus case-wide rejected instruction revisions from the actual case owner. Each `QaConflict` is a closed operation-discriminated `{event,workItem,at,operation,requestId,runId,caseId,expected,actual,input}`; `runId:null` only for `reviseCase`, and `input` is that operation's exact validated rejected body. Generic trace attempts and unrelated cases/runs are excluded. Rejected drafts never set status or replace pinned instructions.

`formatQaMarkdown(document)` is pure: no store/filesystem/network reads, generated time, random IDs or output files. It labels every supplied reproduction fact, provenance, association, rejected draft and exact CLI/HTTP read location. All user-controlled text is literal inside fences longer than its backtick runs, preserving original whitespace/CRLF/Unicode with only a framing newline; empty fields are labelled not supplied. No HTML/unsafe links are activated. Missing fixtures are not invented; external content is **unavailable in this export/reference-only**, not asserted missing remotely. Full JSON is authoritative; identical saved state/query renders identical Markdown. Recorded evidence is neither repair authorization nor acceptance of a new agent handoff.

Illustrative fixture commands only, not existing application/Arc results:

```sh
mw qa-export 10 --selection follow-ups --format json
mw qa-export 10 --selection all --format markdown
```

### Explicit fix and retest associations

`qaLink(runId, caseId, input)` accepts `QaLinkInput` with exactly `{requestId,revision,enteredBy,observationId,target}`. `revision` is the current observation counter, not the selected observation's original counter. Any existing observation kind on the exact source run/case/pin is linkable without upgrading its authority; an untouched entry first needs a real explicit observation, never a fabricated note. `enteredBy` is declared provenance, not authentication; observers remain read-only.

Illustrative `link.json` for an independently existing work item (IDs are fixture placeholders):

```json
{"requestId":"fixture_link_work_0001","revision":2,"enteredBy":{"kind":"operator","label":"operator"},"observationId":17,"target":{"kind":"work-item","workItem":42}}
```

```sh
mw qa-link 10 3 --input-file link.json
```

Targets are exactly `{kind:"work-item",workItem}`, `{kind:"reference",reference:{label,ref}}`, or `{kind:"retest",runId}`. Work must already exist in the source run's exact workspace; any existing status is allowed, without granting repair authority. A reference is opaque and never fetched. A retest must already exist, have a greater run ID, match workspace and application exactly, and pin the **same case ID** to an existing reviewed revision. It may have a different environment/version or already have observations; linking never resets it. Same/earlier runs or a different application return 409 `invalid_retest`; workspace/case mismatches use `workspace_mismatch`/`case_not_in_run`; absent source observations or retest runs use 404 `not_found`, absent work uses `item_not_found`.

The immutable `QaLink` is `{event,at,requestId,enteredBy,source:{runId,caseId,caseRevision,observationId},target}`. Persisted target variants are `{kind:"work-item",workItem,snapshot:{id,workspace,title,objective,source,status,updated}}`, `{kind:"reference",reference}`, and `{kind:"retest",run:QaRun,caseId,caseRevision}`. Work snapshot fields are exact existing Item fields, with no narrower QA text bounds. Saved status is **status at association**, not current resolution. `QaLinkView={link,targetAvailability:"present"|"unavailable"|"not-checked"}` reports same-transaction local work availability; retained retests are present, references always not-checked. Unavailable does not imply when/why a target disappeared.

One `qa-linkObservation` event on the **source run's work item** stores normal operation/request/target/input/before/after/receipt/links plus `association:{enteredBy,source,target}`; event seq/time supply link identity. There is no association table, backlink mutation or target event. The event and receipt commit atomically under the existing write lock. Links leave observation counters, case revisions, instructions, observations and manual verdicts unchanged. Distinct targets may accept the same unchanged entry counter; an intervening observation causes durable `stale_revision`. Request replay precedes current-resource/CAS checks, including after target pruning. A new ID for an existing source-observation/target association saves terminal 409 `link_exists` with `existingEvent` and refresh; exact repeats replay that rejection. No unlink/edit API exists.

Retest creation is **two explicit resumable requests**: first `qaStartRun` / `mw qa-run-start` with a new request ID and complete reviewed `QaStartRunInput` (workItem/workspace, actor, application/environment/version and ordered case revisions). All its entries start untested. Confirm that receipt, then separately `qaLink` / `mw qa-link` with another request ID and `{kind:"retest",runId:newRunId}`. Keep both pending IDs/bodies. A link failure leaves the created run intact: retry/review only that step, never recreate the run or clone verdicts/notes. No export, link, or verdict launches work; submitting evidence through discovery is a separate authorized action with its normal NQ exchange.

Existing retention already protects all case/run anchors, including retests. Merely linked follow-up work is **not** newly retained and may be pruned normally; its immutable seven-field snapshot and original QA context survive on the source anchor. Link-first commits the snapshot before prune; prune-first refuses a new absent-work link. Receipt replay survives pruning. Complete target execution internals/attachments and external evidence are not promised.

Downstream `/qa` review clients can read `selection=all&format=json` for all links/conflicts and expose both selection/format controls. Association and retest actions must be explicit, not autosaved; preserve immutable pending input through errors and refresh after receipts. Show `link_exists` as an existing association, not an endless new-ID retry. Render captured fix status separately from independent later manual retest status, never as a green original verdict. This backend delivery does not implement those UI controls.

**Evidence boundary:** backend source and contracts are delivered for independent engine verification. The implementer did not run self-checks. Independent targeted/full-suite/typecheck acceptance, subsequent browser integration and real Arc checks must supply their own evidence; none is established by these examples or this implementation report.

## Develop

Node runs the TypeScript sources directly (`node src/cli.ts`). The install runs `dist/mw.mjs`, bundled with Effect. The implementer may maintain existing repository regression tests only when the accepted plan explicitly requires it and the files are within its scope; this is product work, not independent acceptance evidence. The test architect alone authors this item's independent acceptance checks outside the plan's scope. Neither maker runs tests or checks, including regression tests, typechecking or verification commands; Made Well executes them. For Made Well's verification, regenerate the package assets with `npm run bundle` before CLI checks, then run affected test files or focused test-name selections and relevant typechecking; this feature has no whole-suite gate. Commit only when explicitly requested.

### Local MCP development tooling (not a product server)

Pinned versions are the official split MCP TypeScript SDK (`@modelcontextprotocol/server` and `/client` 2.4.0), Inspector CLI 2.16.0, and OpenTelemetry API 1.10.0 / Node SDK 0.301.2 / trace and metrics SDKs 3.1.1. The server, Effect 4.0.5, Zod and telemetry exporters are now runtime dependencies for the product adapter; the SDK client and Inspector remain development dependencies. Inspector requires Node `^22.23.4 || ^24.22.1 || >=26.12.1`; this tooling requirement does not raise the packed product's Node `>=24.15` minimum. Use `npm ci` in a supported development runtime; no global tool installation, Docker, collector, provider account, or hosted service is needed.

`test/tooling/mcp-server.ts` remains a stdio fixture exposing only `inspect_composition`, backed by the existing read-only resolver. Its root is fixed explicitly at startup; the optional `component` tool argument chooses a subtree. The fixture does not implement capture, prepare/record, promotion, native Skills/Events, a network endpoint, or a new `mw` command. Its implementation, Inspector and test client remain excluded from the product archive; it shares runtime libraries with the separate product adapter.

The designated non-maker check executor can run the single JSON smoke entrypoint:

```sh
npm run --silent smoke:mcp
```

For a single Inspector probe of an explicitly granted local directory:

```sh
npm run --silent inspect:mcp -- node test/tooling/mcp-server.ts --root /absolute/project --method tools/list --format json
npm run --silent inspect:mcp -- node test/tooling/mcp-server.ts --root /absolute/project --method tools/call --tool-name inspect_composition --tool-arg component=/delivery --format json
```

The fixture registers OpenTelemetry before importing MCP. **Current SDK documentation describes automatic instrumentation, but the installed MCP 2.4.0 runtime emitted no telemetry in independent request probes.** An OTel API positive control exported correctly. This fixture therefore explicitly observes incoming JSON-RPC requests through public stdio callbacks and ends spans/records elapsed duration when matching responses are sent. Its scope is honestly named `madewell.local-mcp-fixture`, not the SDK's scope. Tool errors, protocol errors and interrupted requests remain distinct failures; notifications are not measured as requests. These are local dispatch measurements, not model reasoning or business verification.

Local exporters write JSONL to stderr, or to an explicit absolute `--telemetry-file /absolute/local-trace.jsonl` (append mode). Protocol stdout is reserved for JSON-RPC. The fixture ignores inherited `OTEL_*` configuration, disables propagation and resource auto-detection, and configures no remote exporters. Metrics flush after responses and telemetry shuts down on EOF/signals. This is live development telemetry, not the saved-Store OTLP projection in `src/otlp.ts`.

Corrections to the initial sketch for these pinned versions: import `StdioServerTransport` from `@modelcontextprotocol/server/stdio`, not the server root; `await server.connect(new StdioServerTransport())` is supported. Current OTel exports `ConsoleSpanExporter` from `@opentelemetry/sdk-trace` and takes `metricReaders: [...]`, not singular `metricReader`. Its console exporters do not provide the JSONL/stderr contract here, so this fixture uses small local JSON exporters. `OTEL_TRACES_EXPORTER=otlp` does not replace explicit span processors/exporters; a future backend requires deliberately changing that configuration, not just setting endpoint variables.

Inspector's `--format json` returns one `{result:...}` object; `--tool-arg` is repeatable and JSON-coerces values. A tool `isError:true` prints its result but exits 5, as does an unknown tool. Inspector also emits its own JSON error envelope on stderr. Do not use `--quiet` when inspecting stderr telemetry: it suppresses the child stream. Fixture spans omit tool arguments/results and error text, but protocol results/errors and future SDK instrumentation can contain sensitive data; treat local diagnostic files as confidential. A successful fixture round trip proves local protocol plumbing only, not native host skill activation or complete v7 delivery.

References: [SDK telemetry](https://ts.sdk.modelcontextprotocol.io/v2/advanced/opentelemetry.md), [SDK clients](https://ts.sdk.modelcontextprotocol.io/v2/clients/connect.md), [Inspector CLI](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector/cli).

```sh
npm install
# Made Well verification commands (neither maker executes these):
npm run bundle
# Select only affected files/names, for example:
node --test test/packet-transport.test.ts
npm run typecheck
```


## Isolated autonomy experiment

`src/autonomy-pack.ts` exports the opt-in pack installed as `builtin:grammar`. Existing pinned packs keep their discovery and acceptance behavior. The seven discovery functions and four delivery phases remain the grammar.

Each discovery contribution declares `discoveryContract:"1"` and its own typed findings: intent, observations, requirements, tradeoffs, candidates, artifact dependencies and final confirmation. Stable IDs connect these records. Confirmation refuses missing requirements, changed candidates/artifacts, unknown IDs, invalid dependencies and routing that contradicts promised preparation. It never silently filters broken edges. IDs verify continuity; an independent reading of the raw source still has to evaluate semantic fidelity.

A strict plan assigns each condition an evaluator and inputs available before verification. The independent candidate checker cannot attest future shipment, private maker reports or an operator verdict. Environment input names are declarations; the registered prepare command and actual execution must establish availability.

`mw context-fact <id>` reads standing facts. `--input-file` accepts a versioned set/update/revoke command with a request ID, current revision, source, explicit job audience, scope and a nonsecret declaration. An operator may enter facts directly; a delegated agent must also name its authority reference. These are trusted local declarations, not authentication. There is no automatic conversion of historical prose into permissions. Descendant inheritance stays within the workspace. Revocation and expiry supply tombstones; private maker provenance cannot be rewritten to reach the opposing maker. This is not a secret store.

Maker partials and accepted patches retain exact bytes in the existing item events, keyed by role, base and plan hash. Valid blocked software-maker returns preserve exact private partials before checkout disposal, including corrections against their prepared candidate HEAD. Nonempty extraction saves durable bytes and updates the role cache; genuinely empty extraction saves an empty partial and clears that cache. Extraction failure records the blocked reason and diagnostic without replacing prior good evidence or cache. Retained partials establish neither completion nor continuation authority. Recovery without reconstructing unfinished work is a predicted benefit, with retained storage as its cost, pending independent checks. A changed plan starts clean unless its `resume` explicitly names that role's compatible content hash. Disk partial files are caches, never new authority. Pre-feature legacy partials with no historical metadata retain their old behavior and are explicitly labelled as such. Correction retries reuse a stable candidate identity.

Receiving maker intake and execution packets additionally carry `ownArtifactHistory: { instruction, entries }`, projected from every same-task, exact-role `artifact-saved` event in ascending event order. Complete, partial, superseded-base/plan and pre-reset records remain distinct even when their bytes repeat; no authorized saved events yields `entries: []`. Originators, opposing makers, planners and arbiters receive no new history grant.

Available entries have `{ event, role, referenceOnly: true, status: "available", provenance: "verified", base, plan, partial, sha256, bytes, patch? }`. Verified means recorded content integrity, never compatibility. The complete execution packet supplies the exact UTF-8 strings at `ownArtifactHistory.entries[].patch`, through the existing packet file or inline transport; workers read those bodies directly without an export, context fact, retrieval command or service. No-tool intake keeps descriptors and the collection instruction without patch bodies, independently of snapshot deferral.

Unavailable entries have `{ event, role, referenceOnly: true, status: "unavailable", provenance: "unverified", reason }` and only individually well-formed recorded `base`, `plan`, `partial`, `sha256` and `bytes` fields. Reasons follow this precedence: `invalid-provenance`, `missing-patch`, `invalid-patch`, `hash-mismatch`, `byte-length-mismatch`. Valid empty patches remain available. Invalid evidence never exposes patch bodies or arbitrary event fields and does not itself hold, retry or reset work; required unavailable evidence returns through existing NQ. History predicts less manual transfer and more precise worker context; these benefits are not measured savings or acceptance evidence.


Every `mw export` includes `artifacts/history.json` as `{ instruction, entries }`, even for empty or corrupt-only histories. Entries are the event-ordered union of descriptor-only `ownArtifactHistory` results for `implement` and `test-plan`, preserving repeated-content events, superseded plans/bases, pre-reset evidence, unavailable reasons and permissible provenance. The descriptor fields above remain unchanged; no patch bodies are embedded in the index.

For each available entry, read `artifacts/<sha256>.patch` relative to the export root for the exact recorded UTF-8 bytes. The existing `savedArtifacts` decoder still owns legacy patch files and the conditionally created `manifest.json`. A legacy patch can coexist with an unavailable history descriptor because the decoders retain their distinct validation contracts; file existence does not upgrade availability. Raw `item.json`/events and per-call exports remain compatible. This operator-only export index grants no worker access, application/resume permission or continuation authority. Worker history remains restricted to receiving makers and their own role.


For software maker execution, Made Well fingerprints untracked, non-ignored prepared inputs immediately after project preparation and before restoring maker artifacts. Regular-file bytes and executable mode, or symlink text and type, define identity; timestamps do not. Unchanged supplied resources are excluded from both artifact paths and patch bytes, even if staged. Restored maker files remain eligible. Changed, deleted or replaced supplied resources remain visible to scope assessment and extraction refuses them with `prepared_input_failed`: a base-relative patch cannot represent their prepared predecessor safely. Failed partial extraction records its diagnostic alongside the original failure and leaves the previous durable artifact intact.

`mw retry <id> --replan <reason>` explicitly returns an eligible technical hold to fresh planning on the same task. The nonblank reason is retained verbatim. This requires unmerged software delivery that reached planning with earlier obligations accepted, no outstanding prerequisite and no exhausted unresolved NQ exchange. Authority checkpoints, NQ holds and non-environment check holds still require their existing answers; post-merge shipment uses ordinary retry. The reset atomically archives superseded execution state, clears active planning and subsequent outputs and handles, advances the round once and selects a fresh base. The durable reset receipt retains the full superseded state. Both planner intake and execution receive only reset provenance in `technicalReset`: `event`, the exact `reason`, the prior technical `hold`, `previousRound` and `round`. Normal NQ uses that reason and provenance without copying archived execution payloads into planner context; accepted upstream work, reusable answers, corrections, dependency identities and complete history remain.

A new reset requires exclusive runner ownership, including exclusion of a runner in the same process. A busy response identifies the owner and provides status inspection; retry after current work reaches a quiet boundary and releases ownership. Do not stop healthy work to obtain the lease.

A repeated applied replan retains its original reason and adds no reset until a new hold. Blank reasons fail even on replay. An ordinary retry receipt cannot satisfy a later replan request; ordinary retry after an applied reset is a replay. Ordinary retry otherwise keeps its existing behavior. The latest `continuation-reset` event is the continuation boundary: earlier artifacts cannot restore, appear as continuation options or pass explicit carry-forward, and legacy disk fallback is disabled after a reset. Historical patch bytes and exports remain intact. Receiving makers can read their own pre-reset and changed-base history through `ownArtifactHistory`, strictly as reference material. That visibility does not restore it, offer it as compatible continuation, or permit explicit carry-forward across the reset/base boundary. Changed-plan restoration still requires an otherwise eligible explicit `resume`; the legacy fallback limitation remains unchanged. Newly generated identical bytes receive a new post-reset artifact event. Independent candidate verification still precedes delivery; recovery of an external held task is separate runtime acceptance after activation.


Arbiters can attach per-condition `dispositions`. Current arbiter-originated rework passes relevant `repairConditions` and compatible `continuationOptions`; a later operator request cannot inherit old dispositions as new instructions. All required checks still run. This is targeted handoff guidance, not a scheduler that skips conditions.

Verification records the candidate commit, check definitions, source fingerprints and retained patch references. Changed check sources fail an integrity condition. `mw export` writes the managed bytes under `artifacts/` alongside the call evidence. Fingerprints establish the recorded bytes and before/after stability; they are not an attestation of every byte a subprocess read.

The work view shows a complete YES/NO for discovery and each of its seven functions, accepted outputs, task readiness reasons, tests created and candidate verification. Repaired outputs count only after actual acceptance. Missing usage remains unknown. Exact repeated raw input/candidate fields can use hash-bound pointers elsewhere in the same packet; no source is summarized or fetched from an external reference.

DX prediction: explicit contracts make a broken handoff reproducible. UX prediction: completion and the next owner are visible without reading logs. AX prediction: reusable facts, early artifact tasks, compatible continuation and exact duplicate removal reduce repeated work. These are hypotheses to measure against the isolated baseline, not measured speedups.

### NQ handoff wiring, experimental pack 1.2

`contracts.handoff:"1"` makes existing NQ obligations checkable on the same work item. It adds no queue, supervisor or phase-specific work item. The sender provisions its output; the receiver confirms understanding, flags unclear/ambiguous/missing input and receives clarification through the existing bounded exchange. A phase makes its own decisions. Planning starts to plan, then must settle its assigned choices before handing its output to implementation.

Classification links requirements to `Declare().intent` through `intentIds`, or accounts for non-task material through sourced `intentDispositions`. Candidate `questionRefs` retain the questions that task must settle. Accepted phase `decisions` can name `questionId`; their answers enter the existing `nq-decided` history atomically with the output and phase transition. Later receivers reuse those answers. Explicit question IDs take precedence over prose matching.

This opt-in permits wording clarification while retaining candidate identities, kinds, requirement ownership, artifact identities/sources and routing. Original outputs remain in history. A real change to a fixed implementation plan returns to planning on the same task; implementation never improvises it.

Register supplied physical inputs through `mw init --inputs '<JSON array>'`, using `{id,path,kind,jobs?,sha256?}`. Kinds are `file`, `directory` and `executable`; relative paths and their resolved targets stay inside the prepared workspace, while absolute host paths are explicit bindings. Plan environment references use `input:<id>` and must be bound for the actual `verify` job; add author jobs when they also need the resource. Preparation runs before the check. Missing input becomes the receiving agent's existing NQ question, with the expected path/type and observed failure. The answering originator is not blocked by the receiver's missing resource. Logical citations are not filesystem inputs. File availability does not prove a capability works; functional probes remain in the project's prepare command.

Trusted command/group nodes use the same output, question, input and atomic-record checks without inventing an agent exchange for a command. Their failures use the existing owned function hold. Prepared resources use the existing aftercare lifecycle on success and failure. Older pinned contracts retain their original behavior.

Portable grammar and history verification uses the built/packed executable from an unrelated isolated cwd, shared-decoder export assertions and focused existing packet-transport recipes. Local inline/file recipe execution checks exact large Unicode, CRLF and binary-diff-text bytes, descriptor-only intake, call isolation and bounded failure/interruption cleanup. These local checks do not establish live vendor interchangeability. Independent candidate verification supplies its own executed evidence; installation and real-project smoke in the plant application occur after delivery under the operator's agent. Neither package checks nor these predictions establish deployed plant acceptance or measured speedups.

</details>
