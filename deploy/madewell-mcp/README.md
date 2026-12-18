# Made Well on Hive

This is the installation profile for the [shared server](../../packages/madewell/SHARED.md). See the [architecture decisions](../../docs/architecture.md) for the gateway, actor and terminal boundaries. The profile contains no keys and starts no workloads.

| Item | Binding |
| --- | --- |
| Project | `madewell` in Rivet namespace `default`, pool `madewell-dev` |
| Actor keys | `madeWellProject[madewell]` and `madeWellWorkUnit[madewell, workUnitId]` |
| Server | [User service](madewell-mcp.service) running Node 24.22.1 with RivetKit 3.1.3 |
| Private route | [Caddy relay](madewell-mcp-relay.service) on `rivet-executor` → owner-only Unix socket → Made Well |
| Gateway | [Executor 1.6.11 server definition](executor.json) and the `madewell.org.shared` connection using the `gateway` credential template |
| Agent | On M5, `./mw executor` uses the installed member helper when no explicit credential source is configured. The [Pi Durable adapter](../../packages/madewell/src/executor.ts) supplies the same two operations to a dedicated role. |
| Operator | [Hive launcher](operator) reads the existing Engine configuration and selects this project explicitly. For example, `operator list --state staged` reads its current index. |

## Four-phase preservation on 17 December 2026 UTC

The [operator guide](../../packages/madewell/CONTINUITY.md) describes the four phases. Match the private server and interactive hosts to one immutable package digest. Verify the installed method hashes against the existing Executor listing after each upgrade.

The existing shared connection advertises 22 operations. In the shared service, the host signs `mw_capture` and the three existing collection edits. Project observers can use `mw_archive`, `mw_archive_page` and `mw_prepare`. The drafting role can submit evidence with `mw_submit`. Release authorization stays with the operator. Start a new interactive Pi session to load the new host. A client without a recording adapter sees only the project changes it explicitly makes or reads.

Keep actor keys, role mapping, host roster, Engine, relay, operator launcher and gateway connection unchanged. Deploy the same verified archive to both hosts using each host's own locked dependencies. After a guarded service switch, refresh this connection and check the installed package against its live catalog. The prior server may encounter newer record kinds. Retain its binaries and avoid downgrading over newer data without a compatible reader.

## Earlier Explore v1 on 17 December 2026 UTC

The shared Made Well release is `0.1.0-preview.4`. The private archive contains 77 files. Its SHA-256 is `2493b2bbf595d043f37b56911055216ce4093d14ba22d66535e24d76444330e9`. The Explore guide has SHA-256 `081cd81269f9aa311d009e34daa9daa0fbce6487d279314f30b18d3e157c6bb6`. The CLI, MCP method and host views share the same method digest.

The gateway runs [Executor 1.6.11](https://github.com/UsefulSoftwareCo/executor/releases/tag/v1.6.11) on the original private connection and volume. The [self-hosted build](https://github.com/UsefulSoftwareCo/executor/blob/v1.6.11/.github/workflows/publish-selfhost-docker.yml) is `ghcr.io/usefulsoftwareco/executor-selfhost@sha256:ea8b4d1019cc00c81cb4236d8edc07a12ac75ef465593b89ae652c0800cd33c1`. Its revision matches `4c753d3b1c4a5c4c9d926f718c02c0622635f2f6`. The separate M5 client for stdio hosts uses its existing beta channel at `2.0.0-beta.92`. Both clients use the same Hive gateway.

An ordinary agent can start from “Let’s use Made Well Explore to think about …”. Retrieve `mw_guide` with `{"name":"explore"}`. For an access check the read below returns the available modes and guide digests without opening an inquiry.

```ts
return (await tools.madewell.org.shared.mw_explore_view({ v: 1, mode: "capabilities" })).data.structuredContent
```

The [MCP plugin](https://github.com/UsefulSoftwareCo/executor/blob/v1.6.11/packages/plugins/mcp/README.md) exposes 17 operations on `madewell.org.shared`. Explore adds `mw_explore_view`, `mw_explore_control` and `mw_explore_append`. All three shared writers, including the standalone artifact writer, require a host signature for each approved edit. Seeing the names and supported modes confers no collection authority. Use [the method](../../packages/madewell/skills/explore/SKILL.md) to distinguish an access check, conversation, selected passages and requested session collection.

Hive Pi Durable agents can use `executor` with `{"operation":"mw_guide","input":{"name":"explore"}}`. The named route also works in Explore and Discovery roles. Use the same shape with `mw_explore_view` and `{"v":1,"mode":"capabilities"}`. Non-reporting roles can discover 17 operations. They can discuss Explore and read qualified traces. Pi Durable has no operator confirmation interface or signing key. Reporters have eight reads including guide and view. Human rulings, selection and decisions retain their operator channel. [Rex](https://www.superlogical.com/rex/docs/automate/cli) remains an optional transport. [Rivet](https://rivet.dev/docs/actors/lifecycle/) retains the shared state when a client disconnects.

The installation check verified identical guide bytes and capabilities from M5 and Hive. The isolated test used Executor 1.6.11 with the MCP plugin, a temporary HTTP endpoint, and a separate Rivet engine. It verified collection in both modes, identical retry, qualification recall, index, pause, resume and close. Production verification made no inquiry or trace.

## Interactive Explore

Use the [host enrollment rules](../../packages/madewell/SHARED.md#confirm-collection-on-the-host). M5 and Hive each keep a distinct Ed25519 signing key in a private local `~/.config/madewell/explore-host.json`. The helper points at the installed local member helper. The public keys and operator names alone go in the service owner's `~/.config/madewell-mcp/explore-hosts.json`. The optional user unit drop-in `madewell-mcp.service.d/explore-hosts.conf` contains

```ini
[Service]
Environment=MW_EXPLORE_HOSTS_FILE=%h/.config/madewell-mcp/explore-hosts.json
```

Keep credentials, host profiles and rosters out of the repository and model context. Load `examples/pi-events.mjs` from the immutable release in an interactive Pi session before the final policy filter. Exclude restricted launches. Direct invitations record visible turns in the configured project. Unbound clients must report that automatic recording is unavailable. The Pi Durable adapter runs only at authenticated human ingress. A background worker never signs its own prompt. Preserve the existing operator and audience checks.

To check an installation after a catalog refresh, run the packaged `examples/check-explore.mjs` with `EXECUTOR_AUTH_HELPER` set to the absolute member helper path. It compares the exact guide, method metadata, catalog, approval annotations, proof fields and advertised modes on read calls. Verify the signed writer separately in an isolated project. For an emergency halt to collection on this release, configure an empty roster and reload the service during a guarded window. Reverting to preview.3 removes signature enforcement. Keep unconfirmed writer access closed if an older release has to return.

## Release layout

The package tarball comes from `npm pack` in `packages/madewell`. Unpack it without the leading `package/` component in a new private release directory. Include the matching `package-lock.json` and use `npm ci --include=dev --ignore-scripts --no-audit --no-fund` there for the pinned RivetKit dependency and platform binaries. The user service resolves `~/.local/share/madewell-mcp/current` to this release.

The service and operator use the existing `~/.config/rivet/node.env`. The two independent private files under `~/.config/madewell-mcp` are `actors.key` for actor proofs and `gateway.key` for the upstream bearer. Each holds a distinct random 32-byte value encoded as base64url. Keep the directory at mode 0700 and files at 0600. Preserve them across releases. Only the latter value belongs in Executor's connection credential provider.

The [relay configuration](Caddyfile) restricts the caller to Executor's address on the internal Docker network. Confirm that address after any gateway recreation. A different address requires updating the peer rule. The relay uses the installed Caddy image pinned by digest, a read-only filesystem and no published ports. The image executable needs `NET_BIND_SERVICE` in the capability bounding set. Both mounts are read-only. The relay can open the socket and has no access to key files.

Install the Caddyfile beside `current` and both service files in the user's systemd unit directory. The main unit creates the private runtime directory and starts the relay. Enable only the main unit. The registry connects to the existing Engine. There is no public Made Well listener. Configure only this server and connection. Existing controllers, actor histories, role policies and Pi sessions have separate owners.

## Verification and withdrawal

On M5, `hostguard` must report GO before deployment or service restart. Check the specific user service, the pool registration and the member's effective catalog separately. A new project may have zero actors until its first authorized change. A summary read must leave it that way. Check that an unauthorized request fails, the member can read `mw_list` and `mw_guide`, and model-facing tools contain only `search` and `execute`. Keep synthetic write, approval, restart and failure tests in an isolated project.

To withdraw access, deactivate the new connection and stop the dedicated unit. Preserve the keys and actor data. When rolling back code, restore the prior compatible release and verify the same project and catalog. Do not restart unrelated hosts or replay archived work.

## Isolated build verification

On 15 December 2026 in Chicago, the preview package had SHA-256 `b12c13e6ef6ac497e63f52930670c31db6e02b3bac0821e0ecb9b593e6a02cac`. Its 55 files included both adapters, the CLI and the public methods. The package build, package typecheck, changed test typecheck and 25 focused checks passed on Node 24.22.1.

The isolated integration used the Executor 1.6.10 SDK, MCP plugin and QuickJS runtime, with the [MCP server code at 3890d6f5](https://github.com/UsefulSoftwareCo/executor/blob/3890d6f5e5efd1530f0dba0fe23ada95a39caf86/packages/hosts/mcp/src/tool-server.ts). A temporary Engine and an in-memory credential provider kept test material separate. The check observed 14 upstream operations, a two-tool Pi Durable registry, and a read-only stdio client. It verified a summary, a policy-blocked detail read and both outcomes of a simulated browser decision. All ten test member sessions closed. The operator read the same ID and full source. A separate Engine restart recovered stable WorkUnit IDs, receipts and the corrected review.

The final build added a private socket. Fourteen affected checks passed again on Node 24, including a new socket check, the real Engine restart and the Executor adapter. The socket test checked owner permissions, credential and host rejection, cleanup and the absence of local project state.

## Live installation on 15 December 2026 (Chicago)

The installed `madewell-0.1.0-preview.2.tgz` has SHA-256 `00553b4c9ace3a326dee935df7c49483386b0f9b49018ddc74b62a16e5c87c56`. All 55 deployed files matched the archive byte for byte, as did the corresponding local files. The deployed lockfile and service definitions matched the installation profile. The local host guard reported GO. The main unit was enabled, both units were active with zero automatic restarts, and Engine reported one node in the pool.

Executor had no Made Well catalog before registration. The first private host address timed out from the gateway. Updating the new server to use the internal relay and refreshing the existing project connection resolved it. The relay rejected a different peer (403). A request from Executor without a bearer reached Made Well and was rejected (401). The container published zero ports. The connection's last-health field was empty after refresh. The following checks used actual member calls.

- The member found exactly 14 operations under `madewell.org.shared`. The dedicated stdio adapter exposed only `search` and `execute`. It returned the Discovery schema and denied `mw_rule`.
- `mw_list` and `mw_inbox` returned empty lists. `mw_guide` returned two phases. The trusted CLI also returned an empty staged list. Engine reported zero Made Well project or WorkUnit actors after the reads.
- No live sample, migration, proposal, ruling, promotion or model invocation was needed. The Pi role adapter was checked in isolation. Existing Pi sessions and roles were unchanged. Approval recovery and writes were tested only in isolation.

## Explore catalog update · 15 December 2026, Chicago time

Searching for `explore` originally returned the artifact writer alone. The selected Made Well method could be read by name but the catalog gave a new client no route to it. Both relevant descriptions now direct a caller to `mw_guide({"name":"explore"})` first. The agent follows Made Well’s instructions in the conversation. Saving a named contribution is a separate write. The tool requires a request ID for safe retries. It has no field that establishes human consent.

The updated preview.2 archive has SHA-256 `e7bf32ed7088f025755c1be48a6ca660d42180d5b3511d6db1edb87076ee8458`. The installed 55 files and lockfile matched. Hostguard reported GO before switching the release. The authorized operator refreshed only the existing shared catalog. A fresh Pi 1.7.0 MCP client reached the 14 tools through Executor, found both operations for `explore` and read the exact method bytes. The focused protocol, socket and bridge checks passed. These checks cover tool access and routing. Model choices and consent enforcement are separate from the catalog.
