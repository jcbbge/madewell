# Made Well — Build Plan orientation for Pi Durable agents

**Date:** 2026-12-17
**Status:** Open decision, deferred to the delivery pipeline refactor
**For:** the Made Well agent in Rex session `lunar-meadow` (Build Plan `s-c6eed7e5a26c218e90a5deb81befd9a6`)
**From:** Arc session `misty-valley`, at Josh's direction

**Note from Josh:** when you reach the deliver phase, treat this as a consideration in the architecture
choices for rolling out the refactored delivery pipeline. Nothing here needs action before then.

---

## 1. What exists now

Every interactive harness that starts in a Rex pane now gets the Build Plan orientation at startup:
what the pane is, when to write the plan (before the first step of a multi-step task), and the exact
`buildplan --session <s-id>` commands for that pane's shared session. One source, two hosts:

| Piece | Location |
| --- | --- |
| Orientation text (single copy) | `~/dotfiles/dev-profile/HERE.md` (Hive runtime: `~/.local/share/dev-profile/HERE.md`) |
| Hook command | `dev-profile hook` in `dev-profile/bin/dev-profile`: resolves the pane's session with `buildplan --block "$REX_BLOCK" here`, prints the orientation, and sets `BUILDPLAN_SESSION` (Claude via `CLAUDE_ENV_FILE`). Silent outside Rex and for Focused/Deep launches, which already carry the text. |
| Claude Code, M5 and Hive | `SessionStart` hook in `~/.claude/settings.json`. Verified live on both hosts. |
| Codex, M5 and Hive | `SessionStart` hook in `~/.codex/hooks.json`. Installed; Codex asks Josh to trust it once. |
| Pi CLI, M5 and Hive | Extension `dev-profile/integrations/pi-session-start.ts`, allowlisted in `~/.local/share/pi-isolated/20261215/args.mjs` (and `verify.mjs`, 5/5 pass on each host). Verified live on both hosts. |
| **Pi Durable (Rivet agents)** | **Not done. This dossier.** |

Why the hook was needed: `buildplan` only reads `$REX_BLOCK` when stdin is a terminal
(`dev-profile/buildplan/buildplan.ts:107-110`). Agent shell tools have no terminal, so agents fell back
to a private plan the pane never shows.

## 2. Why Pi Durable is different

Josh's direction: Pi and Pi Durable have no hook files; use **extensions**.

For Pi Durable that means a `defineExtension({ name, sections, tools, hooks })` installed into the
registry in `~/rivet-agents/src/main.ts` (`piRegistry.install(...)`, next to `CodingTools`). Two things
stop a simple section from working today:

1. **System text is stripped.** `roleRequest` in `~/rivet-agents/src/pi-request.ts` runs in every
   `beforeRequest` and drops all system text except a Made Well reading's assigned role ("Only the
   assigned Made Well role can contribute system text"). A Build Plan section would never reach the
   model. Its hashes (`systemSha256`, `sections`) are also part of Made Well's reading checks
   (`readingInput`), so adding a section changes what a reading verifies.
   - The Pi CLI had the same isolation. Its fix: the extension presents its own one message as a user
     turn so the request filter keeps it. A Pi Durable equivalent would be explicit in `roleRequest`.
2. **There is nothing to point at.** Unit agents run in a Docker sandbox (`unit-sandbox.ts`) with no
   Rex pane and no `buildplan` command, and no unit is linked to a Build Plan session (no reference to
   `buildplan`, `planSession` or `BUILDPLAN_SESSION` in `rivet-agents/src` or `rivet-node/src`). An
   orientation naming a session the agent cannot reach is noise.

## 3. The decision for the deliver phase

Which Build Plan session, if any, should a durable agent write to?

- **A. The creator's session (recommended by the Arc session).** `rivet-unit create`, run from a Rex
  pane, records that pane's session on the unit. The extension adds a host-side `buildplan` tool (it
  calls the `planSession` actor on Hive, as `dev-profile/shared/client.ts` does) and a short
  orientation scoped to that session. Josh sees unit progress in the pane he launched it from.
- **B. One session per unit.** The unit creates its own Build Plan session. Visible in
  `buildplan sessions`, but not in any pane Josh already watches.
- **C. None.** Units keep reporting through the unit itself (`unit_view`, LANDED/LIVE) and their plan
  file in `docs/plans/<unit-key>.md`. No change to `rivet-agents`.

Questions the refactor should settle alongside it:

- Does the refactored pipeline keep `roleRequest`'s rule that only the Made Well role contributes
  system text? If so, the orientation travels as a user turn or a tool, not a section.
- Should a unit's plan steps and the Build Plan be one record (the pane mirrors `docs/plans/`), or
  two that must be kept in step?
- Rolling out means redeploying the agents service on Hive while units run: hostguard first, and
  the landing serializer's ordering.

## 4. Provenance

- The hook work was done and verified 2026-12-17 from Arc session `misty-valley`.
- Backups: `~/.local/state/pi-isolated-backup-20261217/` and
  `~/.local/state/dev-profile/backups/20261217-buildplan-hook/` (Hive), `*.bak-20261217-buildplan`
  beside each changed hook file.
- `~/dotfiles/dev-profile` changes (`bin/dev-profile`, `HERE.md`, `integrations/pi-session-start.ts`)
  are uncommitted. That tree also holds someone's unfinished buildplan work from 2026-12-15, so
  `sync-hive` was not used; Hive got the three files directly.
- Pre-existing finding, unchanged: the Pi CLI request filter also drops circadian's turn packets
  (`circadian-turn.ts` returns a custom message, which the filter does not keep).
