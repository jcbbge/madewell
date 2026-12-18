# Operating Made Well

For the [shared installation](packages/madewell/SHARED.md), an agent uses `./mw executor`. The private service runs `mw serve --rivet PROJECT`. An operator uses `mw --rivet PROJECT` with a trusted connection. These paths share Rivet history. Never point a local client at a second copy of that history.

## Portable preview

Use the [package guide](packages/madewell/README.md) for the supported commands. The checkout launcher is `./mw`. Invoke it from a project or pass `--project DIR`. A new install has no daemon and starts no agents. The launcher keeps the calling directory. The store is `.madewell/local/work.sqlite` there. A read never creates a project.

See [Preservation through Landing](packages/madewell/CONTINUITY.md) for authorized visible exchanges, pinned records, cold recovery, replay and the separate operator controls. Keep exported text private. A restored archive grants no permission to run a job or release a result.

## Before the first real reading

- Try `npm run tour --prefix packages/madewell` after building. It uses isolated example data.
- Decide which project directory owns the records. Use the same absolute project path for the CLI and MCP. Verify that local storage is ignored by Git before introducing real material. Never submit unapproved private material to a model or upstream service.
- The local stdio server offers project reads, reversible planning edits and a method catalog. Use `--read-only` for observers. There is no network listener, automatic task execution, promotion on behalf of a person or implicit deployment authority.
- Back up the complete local state directory privately while writers are stopped. Work is local. Moving a terminal, changing servers or copying a file between active installations does not synchronize a queue. Do not edit the database directly.

## Separate authorities

| Scope | Owner today |
| --- | --- |
| New portable work | The selected local project, with a single history and atomic receipts |
| Shared work | The selected Rivet project and its WorkUnit actors. Only the operator can rule, select or record decisions. |
| Session agenda | Its own plan record. A viewer can close independently of the plan. Existing external agendas keep their current writer. |
| Host policy and credentials | The operator of the gateway and agent runtime |
| Old builds and exports | Their original authorities and recorded revisions. No automatic migration is run. |

Use [the installation record](deploy/madewell-mcp/README.md) for Hive, Executor and Rex. The generic Hive controller no longer accepts planning commands. Do not use the older manual to start a controller or replay archived workflows.

## Package a preview

In `packages/madewell` run `npm ci`, `npm run build` and `npm pack --json`. Inspect the tarball. Install that file into an empty temporary project and repeat the documented workflow. Keep the private workspace, recovery records, old binaries, operational prompts, databases and credentials out of any public source export. Only the portable package directory is the distribution candidate. It is marked private until an intentional publication decision.

[Earlier operations](https://github.com/jcbbge/madewell/blob/157144ddfe4f95070bafa2c60bfdc186fca63d4d/OPERATIONS.md) are retained for interpreting legacy evidence.
