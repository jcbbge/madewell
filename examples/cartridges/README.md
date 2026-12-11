# Optional context and gate cartridges

These local examples add selected material and deterministic checks to the existing portable grammar. They do not change its phases, effort/access policy, independent acceptance or external-action authority. No ghost, Ratchet, Lefthook, Rust or Go installation is required.

## Select or remove a pack without changing the console

From the package root, inspect local discovery metadata:

```sh
node dist/mw.mjs cartridges --registry examples/cartridges/registry.json --root "$PWD"
node dist/mw.mjs cartridges --inspect --root "$PWD" --config examples/cartridges/software.json --component /delivery
```

Registry v1 is strict metadata: pack ID/version/domain/description, a root-relative local config selector, declared component/input/output contracts, capabilities and provenance status/source/optional revision. Discovery validates metadata and safe local config presence only. It does not validate upstream claims, install, download, execute, authorize access or resolve a declared contract as implemented. `inspect_composition` and capture resolve actual bindings and nominal compatibility. Empty `packs:[]` is valid.

Installation means deliberately placing reviewed config/skill files within the granted material root using a separately authorized mechanism, then selecting that config in `capture_work`, a project `uses` import, or an explicit compatible future `replace_work`. Nothing auto-installs. For another domain, supply its own methods with the same enclosing nominal contracts. A registry entry is neither executable configuration nor an entitlement.

Use `config:"examples/cartridges/bare.json"` (or no config in a clean root) for the complete established default grammar with zero domain capability cartridges. Removing a project `uses` import or selecting another config affects new work. Existing captures keep exact constraints and bytes even after local files disappear. `replace_work` retains its existing guard against changing attempted occurrences or pinned governing constraints; removal never erases old evidence or silently weakens a pending contract. Compatible unprepared method swaps remain available.

## Prepare selected Ground material

`software.json` binds a local Planning fixture and a local Verification fixture. Their enclosing bindings declare accepted input/output contracts. Optional `args.cartridge` v1 declares:

- `spans`: Ground and/or Rumen participation, not extra stages or proof of work.
- `materials:[{id,path,purpose}]`: explicit retained files in this method's ordinary skill package.
- `rules:[{id,constraint,kind,suffix?}]`: deterministic rules bound to existing resolved `node.constraints` keys. Constraint values and origins remain on the captured node.

After `capture_work(component:"/delivery/planning",config:"examples/cartridges/software.json",...)`, call `prepare_work` with `materialIds:["design-system"]`. The returned `handoff.selectedMaterial` contains the exact CSS bytes, size, hash, encoding, package identity and purpose. Its package payload contains `SKILL.md` and the selected files; unselected support bodies are omitted from that payload. Omitted `materialIds` selects all explicitly declared material; `[]` selects none. Unknown/duplicate IDs fail. A method without a cartridge preserves its prior package behavior and refuses a material selection.

While this handoff is pending, mutation responses project its selected package files instead of reintroducing that package's unselected bodies through the item snapshot. Explicit `inspect_work` and package resource reads still expose the full retained inventory to the root-authorized inspector. This is context selection, not a confidentiality or authenticated multi-tenant boundary. Other packages, explicit context and prior accepted results are not scrubbed by this selection. Selecting bytes does not establish that a performer understood or applied them.

## Evaluate and retain deterministic Rumen evidence

The additive `check_work` tool takes the usual `itemId,revision,requestId,actor`, the current pending `handoffId`, and:

```json
{
  "action": {
    "kind": "write",
    "files": [{ "path": "ui/theme.css", "content": ".button { color: #ff00ff; }" }]
  }
}
```

`kind` is `write` for a proposal or `verification` for supplied candidate bytes. Paths must be normalized relative paths, not commands. `forbid-text` refuses an exact case-sensitive literal occurrence of the string constraint. It is not a CSS parser or semantic design-system audit. `max-lines` requires a positive safe integer constraint and counts logical LF, CRLF or CR-delimited lines; an empty file has zero lines and a final delimiter does not add an extra line. An optional exact `suffix` limits applicability; unmatched files get `not-applicable`, never a fabricated pass.

The returned `check` has identity, actor, time, handoff identity and `evaluation:{version:1,decision,reason,actionDigest,coverage:"supplied-content-only",findings}`. Each finding includes rule/constraint/file identities, supplied-content hash, pass/fail/not-applicable, reason and line count where applicable. An allow means no applicable declared rule failed on these supplied bytes; it is not a claim that all relevant files were supplied or that the proposed action is authorized. Missing rules fail visibly.

Both allow and deny are durable successful evidence mutations in `portable.checks`, the `checks` resource and `portable-checked` events. The event retains the exact action input; the ordinary Store transition and retry receipt commit together. Replay the original request ID/body after an uncertain return, even with its old revision. Changed body conflicts; a genuinely new check needs the current revision and a new identity. No new table, revision scheme or scheduler is introduced.

Record the actual outcome and check IDs in the ordinary `record_work.result.artifact`/sources. Recording a failed check remains possible so failures and partial work can be reported. A denial does not itself prevent recording, independently accept a result, mark work complete or sandbox unrelated host writes. The checker performs no command, file write, Git action, merge or deploy.

## A host adapter must enforce the returned decision

`dist/cartridge-gate.mjs` is an optional explicit host gate over the same service, constraints, Store and receipts. Give it a saved complete `check_work` input JSON with the actual proposed bytes:

```sh
node /absolute/package/dist/cartridge-gate.mjs \
  --root /absolute/material-root --store /absolute/private/madewell.db \
  --input /absolute/pending-check-request.json
```

It prints JSON and exits 0 only for allow; denial and errors exit 1. An authorized host can wrap a command with this gate using `gate && action`, or explicitly configure its Git hook runner to honor that exit. The example does not install hooks or translate Claude/Codex/other native hook protocols. Snapshot input must match the exact candidate/action the host is about to execute. A stale snapshot or an unwrapped write is outside its prevention claim. Reusing an old allow receipt does not approve changed bytes. Concurrent hosts must manage the current revision rather than sharing a mutable request file.

The source-only `runTransitionAdapter` export in `src/cartridge-adapters.ts` reuses the existing Effect process-group runner for an explicitly authorized executable/argv/cwd/stdin/environment/time budget. It can invoke installed Lefthook (`command:"lefthook",args:["run","pre-commit"]`), Ratchet or ghost once the host supplies their reviewed version-specific arguments. It is never imported by MCP, selected by a registry entry, or retried automatically. No shell interpolation of arguments occurs. Missing/nonzero executables return failed process evidence; timeout returns unavailable. Retain stdout/stderr/exit evidence with `record_work` after the external action. A lost return remains uncertain external execution: inspect before deciding whether another invocation is authorized. This generic seam is not an upstream configuration parser or native-hook compatibility claim.

## Upstream identity and compatibility are separate

Public sources matching the blueprint's descriptions were inspected, not installed or copied:

| Capability | Descriptor-matching upstream snapshot | Verified boundary |
|---|---|---|
| Deterministic tool rules | [itsthecsguy/ratchet](https://github.com/itsthecsguy/ratchet/tree/8ba7c6f2137c7963d6a728237136434c41dfd5e7) | Rust `ratchet` CLI; harness-specific deny output. This checker does not implement its DSL or claim equivalent coverage. |
| Selective context | [block/ghost](https://github.com/block/ghost/tree/a2d73235df29bd779f244c23f27904a67cdc00b4) | TypeScript `@design-intelligence/ghost`; gather, host selection and pull. Its CLI/format are preview interfaces; gather/pull can also write local events. |
| Git process gates | [evilmartians/lefthook](https://github.com/evilmartians/lefthook/tree/1033144372c7b3ef7ede35536649ae52b6617f4a) | Go hook manager; explicitly installed wrappers call `lefthook run <hook>`. No hook installation occurs here. |

The checked-in dossiers do not establish historical selection of these exact projects/versions. These are verified technical-description matches, not confirmation of historical operator intent. No upstream performance, binary-size or equivalence claim is adopted. The two example skill bodies are local integration fixtures; no canonical method-library snapshot was edited.
