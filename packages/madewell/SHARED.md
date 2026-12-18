# Using Made Well through Executor

In a shared project, Executor carries agent requests to Made Well. Rivet owns the history. The operator uses the same project from a trusted CLI. A terminal can disappear during a meeting without taking the work with it.

```text
Pi Durable role or stdio client
    search, execute → Executor → Made Well /mcp ─┐
                                                 ├─ project actor → WorkUnit actors
trusted operator → mw --rivet PROJECT ────────────┘
```

## One project, one writer

The actor key for `madeWellProject` is `[project]`. It owns artifacts, readings, decisions, agendas, an ordered project index and retry receipts. The key for `madeWellWorkUnit` is `[project, workUnitId]`. That actor holds the full revision history, including the evidence, assignments, blockers, next action and decision links. Session checkboxes live in the agenda. They cannot promote or finish a unit.

Reads address existing actors. A list or event poll reads the index alone. A detail read checks the requested revision against the hash in the index. An unavailable actor fails the read. There is no fallback to local data.

Writes validate at one committed sequence. A batch affecting WorkUnits first saves the validated changes and their IDs to the project journal. Each actor appends its own next revision or acknowledges an identical retry. Once all acknowledge, a single project transaction publishes the index, events and receipt and clears the journal. Until then readers see the previous commit. A retry or the next writer completes a pending batch first. A stale choice fails as a whole. Reusing a request ID with different input fails.

A local `.madewell/local/work.sqlite` and a Rivet project are separate histories. This installation creates no imports or synchronization jobs. Keep existing work with its current writer until an explicit migration preserves IDs, revisions, receipts and links.

## Agent connection

Use `mw executor` as the stdio command. It connects to the member endpoint at `http://127.0.0.1:4788/mcp` or a loopback `EXECUTOR_MCP_URL`. Set **one** absolute path. `EXECUTOR_AUTH_HELPER` names an executable that returns the member authorization header for `--value`. `EXECUTOR_KEY_FILE` names a private file containing the member key. Keep the credential with the tool host, outside the model and its sandbox. The adapter obtains a fresh credential for each new session. `--read-only` limits the role to summaries, detail reads and methods.

The surface has two operations. Search with `{}` to see the intersection of the role and Executor catalog. An exact name returns its input schema. Use the returned name in `execute`.

```jsonl
{"name":"search","arguments":{"query":"mw_list"}}
{"name":"execute","arguments":{"name":"mw_list","input":{"state":"staged"}}}
```

### Start Explore

In an enrolled Pi session a direct Explore invitation activates the trusted host. It retrieves the selected methods through Executor and records visible turns. An access question, search or method read is inert. Other agents can use the same public guide in conversation. They may describe recording only when they receive host confirmation.

```ts
const result = await tools.madewell.org.shared.mw_guide({ name: "explore" })
return result.ok ? result.data.structuredContent : result.error
```

The restricted role can make the same request with `execute` and `{"name":"mw_guide","input":{"name":"explore"}}`. Both paths read the method selected by the Made Well server. Read `mw_explore_view` with `{"v":1,"mode":"capabilities"}`. Use `mw_explore_control` for an authorized inquiry and `mw_explore_append` for [attributed finds](README.md#what-explore-collects). The adapter can narrow its advertised modes. The embedded bridge option `{ allowSession: true }` never creates a grant. The three shared writers, including `mw_explore` for standalone material, require a trusted host. An answer can finish the conversation. Discovery takes selected source IDs only on direction.

Discovery is independently available through `mw_discovery`. Supply a stable `requestId` on every edit. `mw_read` restores the source and method. `mw_review` saves a draft and `mw_brief` shows the choices. A draft by itself stages nothing. Agents may inspect a promoted unit with `mw_prepare` and submit work or evidence with `mw_submit`. Rulings, selection, decisions, fixing a brief, acceptance and landing authority remain with the operator.

`mw_archive` reads a record at a chosen revision across [all four phases](CONTINUITY.md). Use `mw_archive_page` with an exact ID and revision for larger records. Use it through the same connection and audience. When the person requests reply capture, `mw_review` and `mw_amend` accept an optional `reply` with exact visible text and optional `by`. The shared ledger keeps the history. A local SQLite project holds its own history separately. [Recovery and replay](README.md#recover-a-saved-reading) explain the boundaries.

If a call returns `approval_required`, show the operator the Executor URL. After a decision, repeat the same call in that conversation within four minutes. The bridge resumes the held session using only the execution ID. It cannot grant approval. Closing a bridge or restarting Executor can end the pending approval. Recheck the project and retry the original input with the same request ID. A fresh authorization may be necessary. Completed changes survive independently on Rivet.

For a dedicated Pi Durable role the host can take its complete tool set from the same adapter. The host owns its lifecycle and provides a member key. The adapter starts no models and adds no tools to existing roles.

```ts
import { bridge } from "madewell/executor"

const gateway = bridge()
const tools = gateway.tools // use as the role's tools in pi({ ..., tools })
// On host shutdown
await gateway.close()
```

Keep the role separate from a generic Executor code tool or a direct Rivet connection. Give the role an explicit prompt and only the context assigned to it. Approval sessions are scoped to the actor and conversation. Pi treats `execute` as unsafe to replay automatically.

## Confirm collection on the host

Shared HTTP accepts only an installed host's signature for an exact collection edit. This applies to `mw_explore`, `mw_explore_control`, `mw_explore_append` and `mw_capture`. The last operation is reserved for the trusted host of an explicitly recorded exchange. The optional transport attachment `hostProof` is public evidence of a single edit. It carries no key material or reusable bearer credential. The host signs the normalized operation, exact arguments including revision, project, audience, mode, branch, host key ID, issue time and expiry. The server derives operator identity from its own roster. The signature lasts at most 20 seconds. The same request cannot authorize changed material. The receipt is scoped to the caller, operator, branch, mode and action. Validation precedes retries and storage. Keep system clocks synchronized.

- A missing roster disables shared collection, including the old standalone writer. `requiresHostProof` stays true. Supported `writeModes` describe the installation. A reporter may see an empty list. The normal guide and read paths work without enrolling anyone. Agents without the host stay in conversation. Never fall back to a different writer.
- The [Pi binding](examples/pi-events.mjs) pairs interactive input with accepted messages and completed visible answers. It installs no commands or model tools. The host verifies every phase step, signs each event and receives a revision. The model never chooses the key path, project, operator, branch or approval.
- The [Pi Durable binding](examples/durable-events.mjs) belongs at authenticated human input on a dedicated actor occurrence. Pass its bound actor client, occurrence, per-request guide projection and visible status callback. Only trusted interactive submissions enter `prompt`. Match the root, request, submission, exact user entry and completed answer before keeping the reply. Scheduled prompts, generic agent tools and planner roles have no signing key. A tool-only connection can read the guide and cannot observe an exchange.
- The public `createExploreSession` port accepts a host enrollment, stable origin and optional private checkpoint. Other stacks can implement this port. The server requires a valid per-event proof and the existing branch and operator constraints regardless of provider.
- The operator’s machine account, the installed host and the service are trusted. The key signs an assertion from the host, not a biometric identity. Isolate untrusted processes from those accounts and their files. The host stops sending immediately on pause or exit. A transmission already accepted may finish. Review a missing receipt before any further action. Never replay a paused gap or reauthorize from a remote active flag.
- Require a fresh direct invitation on a new branch. For a paused or interrupted exchange require an explicit resume, the same operator, project, method and last confirmed revision. A stale writer cannot displace the new branch. Reading a trace grants no authority to resume.
- `provenance` accompanies recall in structured data and protocol metadata. `linkedOperatorPassages` gives references to verified words, never votes. Read them with their later qualifications. Absence leaves the idea open.

To bind an interactive host, install the built package and load `examples/pi-events.mjs` only in that host's interactive profile. Keep a private owner-only regular file at `~/.config/madewell/explore-host.json` with `project`, a loopback Executor `url`, an absolute member `helper` and a locally generated Ed25519 PKCS#8 PEM `privateKey`. Each host generates its own pair. Register only its SPKI PEM public key alongside an operator alias on the upstream. Rotate or remove the public entry to revoke a host. Never copy a private key into a project, transcript, gateway configuration or handoff.

The read-only command `node examples/check-explore.mjs` compares the installed method, advertised method, phase, 22 shared operations, host confirmation fields, modes and effective Executor approvals. Supply any expected approval-gated tool names as arguments for installations with different policies. Run it with the configured member credentials. A mismatch stops verification. It never changes policy or refreshes the catalog.

## Upstream service

Install the built package with `rivetkit@3.1.3` beside it. The portable CLI and stdio backend do not load RivetKit. Run `mw serve --rivet PROJECT` in the selected pool with an existing Rivet Engine. One service configuration serves one project. Keep instances for a given pool and actor registry on the same project and keys. The command starts the Made Well registry and a Streamable HTTP listener. It never starts an Engine. Add `--read-only` to restrict the entire service.

| Setting | Meaning |
| --- | --- |
| `RIVET_ENDPOINT`, `RIVET_TOKEN`, `RIVET_NAMESPACE`, `RIVET_POOL` | Engine access for this registry. Use HTTPS or loopback. Keep the token out of URLs. |
| `MW_RIVET_SECRET_FILE` | Private signing key of at least 32 bytes. The host signs short-lived proofs bound to the actor key and role. Keep this key with the service and trusted operator. |
| `MW_MCP_TOKEN_FILE` | Independent random base64url bearer value, 32 to 256 characters. Provision this value only into the gateway credential provider and the service. |
| `MW_MCP_HOST`, `MW_MCP_PORT` | Defaults to `127.0.0.1` and `7481`. The only endpoint is `POST /mcp`. |
| `MW_EXPLORE_HOSTS_FILE` | Optional owner-only roster file containing a JSON array of `{operator, publicKey}` entries. Use distinct keys. Operators sharing a project can read its approved material. |
| `MW_MCP_PEER` | Exact gateway peer IPv4. Required for a private non-loopback TCP bind. Use an isolated same-host link. The listener does not terminate TLS. |
| `MW_MCP_SOCKET` | Optional absolute path to an unused Unix socket in a private owner-only directory. The server opens only the socket. Set `MW_MCP_HOST` to the relay service name and `MW_MCP_PORT` to its upstream port. Omit `MW_MCP_PEER` and enforce that restriction on the relay. |
| `MW_REGISTRY_PORT` | Loopback registry port, default `6481`. |

Use regular, owner-only, single-link secret files. Keep all three credentials distinct. The service checks the host and bearer, rejects browser origins and limits requests to 4 MiB. The TCP listener or private relay checks the peer. Keep transcripts, job inputs and operator identities out of the connection definition.

On Executor 1.6.10 register a remote Streamable HTTP MCP server named `madewell` with automatic negotiation and an API-key authentication template. Bind its token variable to the Authorization header with the Bearer prefix. Create the project connection as `madewell.org.shared`. The API key value belongs in the credential provider. Never put a literal token in registration metadata, tool code, a query string or a command line. Members granted that connection can read project material, including source bodies. Keep sensitive projects in separate authorization scopes.

The ordinary tool path works without forwarding MCP Skills or Events. Compatible upstream clients can opt in to Skills and cursor polling. Do not infer extension forwarding from successful tool discovery.

## Operator

Set the trusted Engine variables and signing key on the operator host. Use the project key for every command. For example, `mw --rivet PROJECT list --state staged` reads the same index and `mw --rivet PROJECT brief DISCOVERY_ID --full` shows the evidence. Human `rule`, `select`, `decide`, `deliver` and `land` commands require that trusted path. A name in a note is attribution. Authorization comes from the connection.

Removing a gateway connection stops that route. Stop the dedicated service to withdraw this registry. Preserve the actor data and signing key for recovery. Never start a second writer against the same history.
