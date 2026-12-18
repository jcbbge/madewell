# Made Well

Bring a transcript, notes or a rough idea. Work out what changed. Choose proposals when you have time. Keep the plan for this sitting separate from the work itself.

**[Start with the map](FOUNDATION.md#the-shape-of-made-well).** Explore and Discovery are both available directly. You can keep a thread open, bring an existing transcript to Discovery, or finish with no new work. [Follow the Arc V3 method](docs/discovery.md).

In an enrolled interactive Pi session, “Let’s explore…” starts a recorded exchange. Project readers can read saved turns. Say “without recording” to opt out. See [capture and replay](packages/madewell/CONTINUITY.md) for the confirmation indicator and recording controls.

**Use the [portable package](packages/madewell/README.md).** The package contains the CLI, MCP server, TypeScript API, seven built-in skills across four phases, SQLite adapter and an example extension. It runs locally with Node 24.15 or newer.

```sh
npm ci --prefix packages/madewell
npm run build --prefix packages/madewell
npm run tour --prefix packages/madewell
./mw help
```

Run `./mw` from this checkout or point to its absolute path from a project. `mw discovery meeting.txt --kind transcript` opens a reading. `mw read ID` returns the pinned method with the source and notes for your collaborator. `mw brief ID` shows the draft. `mw brief ID --full` includes the seven lenses, evidence and operator rulings. `mw list` shows the work that survived review. `mw plan "Today"` starts a separate agenda. `mw mcp --read-only` serves an MCP client over stdio.

| If you want to… | Start here |
| --- | --- |
| Understand the work model | [Foundation](FOUNDATION.md#work-decisions-and-attention) |
| Use the CLI or build an integration | [Package guide](packages/madewell/README.md) |
| Follow a line of thought | [Explore](packages/madewell/skills/explore/SKILL.md) |
| Reconcile evidence with existing work | [Discovery](packages/madewell/skills/discovery/SKILL.md) |
| See the boundaries between the application and its hosts | [Architecture and sources](docs/architecture.md) |
| Add a domain method | [Example cartridge](packages/madewell/examples/accessibility/cartridge.json) |
| Operate the preview and check its limits | [Operations](OPERATIONS.md) |

**Distribution.** Build and pack only `packages/madewell`. The repository root holds development files and historical material. The root runtime, historical bundles and [earlier manual](https://github.com/jcbbge/madewell/blob/157144ddfe4f95070bafa2c60bfdc186fca63d4d/README.md) are retained for reference. The old commands and archived versions have no authority over a new session. The [four-phase archive](packages/madewell/CONTINUITY.md) connects selected work to review and landing evidence. Operators retain the release decisions.
