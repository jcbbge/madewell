# Where the work lives

**15 December 2026 · Portable and shared installations**

The [shared service](../packages/madewell/SHARED.md) runs Made Well upstream of Executor. On Hive the intended authority is Rivet. Agent access uses the two-tool adapter. The portable installation below remains independent. Neither mode mirrors data into the other.

Install Made Well once. Use `mw` in a terminal or let an MCP client launch `mw mcp`. Both use the same commands, rules and project store. A new contributor needs Node and a checkout. The first write creates local state. There is no account, daemon, model download, browser, terminal integration or network service to arrange.

## Who owns each decision?

| Concern | Default | Optional installation |
| --- | --- | --- |
| Meaning of an artifact, a proposal, a decision and a session | Made Well, in TypeScript and Effect | Same application contract |
| Durable state | One project directory with local SQLite storage | A Rivet project actor coordinates one actor per stable WorkUnit ID |
| Human interaction | CLI and any editor | Another terminal, a multiplexer or a graphical client |
| Agent interaction | Standard MCP over stdio, scoped to the selected project | A Pi Durable or stdio adapter exposes `search` and `execute` through Executor |
| Methods | Explore and interactive Discovery | Opt in to domain-specific methods where the application runs |
| Delivery and Landing | Record selected work and evidence | An operator fixes the brief, accepts a reviewed result, identifies the destination and confirms the observation. No dispatch or destination write. |

A single package contains both clients of the application layer. The MCP server is the protocol adapter. The CLI is another adapter. Neither decides when to stage, dismiss or promote a proposal. Keep the durable checks below both. No provider or harness is selected implicitly.

## Evidence for the installation boundaries

These decisions use the [Executor 1.6.10 MCP plugin](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/packages/plugins/mcp/README.md), [Rex CLI](https://www.superlogical.com/rex/docs/automate/cli) and [Rivet actor keys](https://rivet.dev/docs/actors/keys/). The installation checks identified Executor revision `3890d6f5`, Rex preview.25 at `b070aae6`, and RivetKit 3.1.3. That inspection predates the current adapter. See the [installation record](../deploy/madewell-mcp/README.md) for the subsequent Executor upgrade.

### Executor

The [earlier proxy manual](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/apps/docs/mcp-proxy.mdx) and [MCP plugin](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/packages/plugins/mcp/README.md) describe Executor as a server to its downstream clients and a client of upstream MCP services. [Self-hosted stdio](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/apps/host-selfhost/executor.config.ts#L20-L48) is conditional. A process on a laptop is outside the gateway container.

**Decision.** Ship Made Well independently. For Josh, an agent goes through Executor. The gateway connects to the private [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-06-18/basic/transports) endpoint. Separate tool names let [Executor policy](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/apps/docs/concepts/policies.mdx) distinguish a summary read from an edit. Credentials and approvals stay with Executor. The package keeps a separate local stdio command.

The original catalog inspection found extra names in Executor and a single `executor` tool in the existing Pi bridge. The dedicated Made Well role uses [a separate adapter](../packages/madewell/src/executor.ts). It offers only `search` and `execute`, validates every argument, restricts the connection, and keeps [browser approval resumption](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/packages/hosts/mcp/src/tool-server.ts#L799-L826) internal. It never supplies an approval decision. A role must receive this pair alone. Test the actual role and member connection before relying on live access.

The [Hive installation](../deploy/madewell-mcp/README.md) keeps Executor on its existing [private bridge](https://docs.docker.com/engine/network/drivers/bridge/). The gateway could not reach the original host address. A small [reverse proxy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) checks the [immediate peer](https://caddyserver.com/docs/caddyfile/matchers#remote-ip) and forwards to a private Unix socket. Made Well still verifies the host and credential. The relay holds no actor key, exposes no public port and stores no work. The operator goes directly to the same Rivet project. Rex has no part in serving requests.

### Rex

[The CLI](https://www.superlogical.com/rex/docs/automate/cli) and [server API](https://www.superlogical.com/rex/docs/automate/server-api) provide session and pane operations. **Decision.** A viewer can run in a Rex pane or an ordinary terminal. Terminal identifiers, session environment and process lifetime have no meaning in the data model. A session plan is a separate agenda with phases and checkbox steps. It may include “read notes” or “discuss the open question”. No staged item or ADR is copied into it. A pane closing does not change work. Existing plans keep their existing writer until explicitly imported. Two writers must never try to keep the same agenda in sync.

### Rivet

[Actor keys](https://rivet.dev/docs/actors/keys/) address a durable entity. [Actions](https://rivet.dev/docs/actors/actions/) may interleave. [Lifecycle](https://rivet.dev/docs/actors/lifecycle/) distinguishes sleeping from destruction. [Actor SQLite](https://rivet.dev/docs/actors/sqlite/) supports per-actor transactions. **Decision.** Each stable WorkUnit ID has one actor. A separate project actor publishes a batch only after every affected unit acknowledges its revision. The [journal](../packages/madewell/src/rivet/ledger.ts) preserves the exact request and receipt across interruption. No network call runs inside a transaction. [Connection authentication](https://rivet.dev/docs/actors/authentication/) and per-action checks bind the actor key and role. A single reading can produce many independent outcomes.

The old Hive controller registered a planning actor in the same process as generic WorkUnit and credential renewal. Detach planning from the controller. Preserve existing actor records, receipt validation, the generic unit host and the distinct Pi Durable host. Removing a binding must never default to full execution. Enabling the new MCP adapter, moving a store or authorizing Delivery would each be a separate change.

## Continuity through four phases

[Executor’s MCP integration](https://github.com/UsefulSoftwareCo/executor/blob/v1.6.11/packages/plugins/mcp/README.md) gives agents the same named operations at one connection. An interactive host confirms and signs each authorized exchange edit through that gateway. Ordinary agents submit work or evidence. The operator uses a separate trusted path.

[Rex sessions and blocks](https://www.superlogical.com/rex/docs/automate/cli) own the work surface. A change of branch ends the local invitation. A fresh reader requires only the chosen project and record reference. The [Rivet actor key](https://rivet.dev/docs/actors/keys/) keeps the same shared unit address through Landing. A local owner can choose SQLite independently.

People regain the exact turn or correction, with an explicit cost in stored private text. Developers implement a small recording port and preserve revision history. Agents can request a pinned page without using model context as storage. Page reads trade additional requests for bounded replies. The [recovery procedure](../packages/madewell/CONTINUITY.md) separates an observed result from authorization to act.

## MCP compatibility

Use the [2026-07-28 revision](https://modelcontextprotocol.io/specification/2026-07-28) and its [SDK discovery support](https://ts.sdk.modelcontextprotocol.io/v2/migration/support-2026-07-28). Keep an ordinary tools path for clients without extensions. Avoid unsolicited prompts and opt-in by implication.

- [Skills](https://modelcontextprotocol.io/extensions/skills/overview) use advertised resources. List concise metadata, read the selected instructions on demand and keep activation under client control. Supply public methods only. Never offer the project filesystem as a resource tree.
- [Events](https://modelcontextprotocol.io/extensions/events/overview) is a Beta extension. Follow its [wire schema](https://github.com/modelcontextprotocol/ext-events/blob/537c03d0815f422ce2b347651185164d53abbd32/schema/beta/schema.ts). Prefer cursor-based polling for the local process. Clients can reconnect without a listener. Deliver changed IDs and revisions, leaving private bodies behind explicit reads. A gap requires a fresh read.
- Executor’s [Skills](https://executor.sh/docs/skills) and [Events](https://executor.sh/docs/mcp/events) documentation describes its own runtime. A gateway that can call a tool has not thereby proved that it negotiates extensions or forwards polls. Use end-to-end evidence for those claims.

## Cost of the split

Developers keep one command contract and an optional host dependency. They also maintain the cross-actor journal and verify the gateway on upgrades. People can return to the same work from a different terminal. They must choose a project explicitly and reconcile any prior history before migration. Agents can search summaries and load only the required material. The restricted adapter adds a gateway round trip and requires a fresh approval if a pending session is lost. A full Ground search can wake individual WorkUnits. Lists and polls use only the project index.
