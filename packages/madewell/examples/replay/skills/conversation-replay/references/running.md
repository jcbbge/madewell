# Local runner

Use Node 24.15 or later in `examples/replay` of the Made Well package. The examples use paths chosen by the operator. Outputs must be new directories under an existing private parent outside the checkout. From the repository root, inspect the optional method with `./mw guide conversation-replay --cartridge packages/madewell/examples/replay/cartridge.json`. Selecting it changes no defaults.

## No inference

```sh
node replay.mjs prepare --source "$SESSION" --phase explore --out "$CASE" \
  --model "$FIRST" --model "$SECOND"
node replay.mjs report --case "$CASE"
```

For [saved material](../../../discovery/README.md#start-from-an-archive) use `prepare --archive FILE --out DIR` in place of `--source`. Only an explicit `--archived-method` selects trusted saved Discovery instructions. A case prepared without models makes no outbound requests.

Set `SESSION` to a Pi session JSONL, a marked `.exchange.json`, a JSON array, or JSONL messages with `role` and `text` or `content`. Use `user` and `assistant` for speaker names. A source with only user turns is valid. Choose `--leaf ENTRY_ID` for a branched Pi file. Export a text equivalent explicitly for images or unsupported content. Only visible text is eligible. Keep the original separately. Raw provider responses, private reasoning and tool messages are excluded. A pasted secret or quoted answer in human text is still human text.

Use `--phase discovery --mode exchange` for [initial material followed by optional later contributions](../../../discovery/README.md). The input is a Discovery evidence file. Never pass expected outcomes or the reviewer’s notes as evidence.

Use `--phase discovery` for a single blind reading. Override with `--mode turns` or `--mode reading`. Select a different method with `--cartridge PATH --phase ID` or `--guide FILE --phase ID`. The former resolves the package’s selected skills in order. A custom guide in turns mode is used verbatim. Other cases include a short role boundary. Review the effective system text in `case.json` and the exact outbound inputs in `inputs.jsonl`. The case also contains the visible control and original file digest. Keep both private.

For existing recordings omit models and add one `--record label=FILE` per recorded candidate at preparation. Matching is exact and ordered. A shorter matching prefix is displayed with missing answers. A reading recording must have the same serialized transcript as its user input. For a controlled prompt comparison, prepare another case with the same inputs. Compare with `node replay.mjs report --case "$CASE" --other "$SECOND_CASE"`. A case’s guide is the proposed replay configuration. It says nothing about the system instructions in an imported recording.

## Fresh inference

Use explicit `provider/model` IDs. At preparation, `--effort high`, `--max-output 8192` tokens per call and `--timeout 240` seconds are the defaults. Set `--max-calls N` to cap started calls across all models including retries. Default is one call per input per target. A smaller cap may leave later targets unrun. The limits count adapter invocations. Provider billing, internal retries and support for effort or token settings can vary. The runner requests zero SDK retries. No amount in currency is guaranteed.

```sh
node replay.mjs run --case "$CASE" --live "$CASE_HASH" --pi "$PI_SDK"
```

Use the hash from preparation and the existing local `@earendil-works/pi-coding-agent` package directory for `PI_SDK`. The optional adapter uses Pi's `ModelRuntime` with configured authentication and the local catalog. It supplies visible history only. It never interprets a user turn as a shell command, file reference or slash command. Check the reported target and partial results. Prompt identity describes input to the adapter, without claiming to know a provider’s internal instructions.

A rerun skips successful turns. A failed or unanswered turn blocks the rest of that target until an explicit `--retry` within the original call cap. At most 14 restarts per model per case are possible. If an abrupt exit leaves `running`, check its PID and preserve the evidence. Remove only a confirmed stale lock for that same case. An interrupted call counts. A damaged event log must be inspected before more work.

To use another approved local harness, replace `--pi "$PI_SDK"` with `--adapter /absolute/path/to/trusted.mjs`. It executes locally with the caller’s authority. Review the code and its dependencies first. Export `async function reply({model,system,history,effort,maxOutput,timeoutMs,signal})`. History contains only `{role,text,at}` for this target, ending with the current user input. Return `{status:"stop",text}` and optionally `usage` with numeric input, output, totalTokens and cost.total. Return a partial status such as `length` or `error` on failure. Honor cancellation and do not retry or invoke tools. The runner admits only visible text and known usage fields. It cannot police a dishonest adapter.

The CLI announces the experimental mode and ceilings on stderr before dispatch. A local report never sends inputs. `run --live` sends the pinned recording through the adapter as replay. It does not create an interactive conversation. Each model receives an opaque session identifier for the case, stable over resumption and distinct across models. No existing host session ID is reused.

Use `--max-input-bytes N` to stop before the sum of system and visible message UTF-8 bytes would exceed N across models, retries and restarts. This covers the repeatedly sent history. It excludes provider formatting and wire overhead. `--stop-cost-usd N` is an optional stop threshold checked before the next call. It stops all subsequent calls on a missing response or missing reported cost. One final request can cross a spend threshold. Use count and size ceilings for hard bounds. Estimates, subscription charges and confirmed bills have different meanings.

## Human evaluation

Events under `events/` preserve request order, timing, adapter, hashes, attempts, visible replies and reported usage. Missing measurements stay unknown. Request history derives from the pinned input, its timestamp and earlier successful events for that target. Exit 2 means at least one planned reply is missing. Keep unknowns visible. Preserve outputs for failed cases even if an adapter cannot be resumed.

Supply a review only when rendering. `node replay.mjs report --case "$CASE" --review "$NOTES"` writes another local report. For comparisons, include all case hashes in command order. The numbers index inputs from one. For a blind reading, annotate input 1 and cite the original turns in the text.

```json
{
  "cases": ["the digest printed by prepare"],
  "by": "Reviewer",
  "title": "What changed when the person redirected us?",
  "summary": "The guide kept an example that the person wanted to leave behind.",
  "notes": [
    {"turn": 3, "title": "Return", "text": "The words ‘that other one’ refer to an example in the original exchange.", "dependent": true}
  ],
  "next": "Retest with an explicit change of topic and a genuine return."
}
```
