/** @import {Archive} from "../../src/archive.ts" */
/** @import {Entry} from "../../src/contract.ts" */
/** @import {Options, Source, Turn} from "./types.d.ts" */
import { existsSync } from "node:fs"
import { check, exchangeData, json, read, sha } from "./sources.mjs"

/** @param {Entry<"artifact">} entry */
function material(entry) {
  const { name, kind, text, by, medium, exploration, sha256 } = entry.data
  check(entry.kind === "artifact" && typeof text === "string" && sha(text) === sha256, "Artifact digest mismatch.")
  return { name, kind, text, by, medium, exploration }
}

/** @param {Extract<Archive,{kind:"discovery"}>} bundle @param {string} hash */
async function discovery(bundle, hash) {
  const { v3, sources, context } = bundle.record.data
  const artifacts = new Map(bundle.artifacts.map(a => [a.id, material(a)]))
  const batches = v3?.intake ?? [{ revision: 1, sources, context: context.map((_, i) => i + 1) }]
  check(
    JSON.stringify(batches.flatMap(b => b.sources)) === JSON.stringify(sources) &&
      JSON.stringify(batches.flatMap(b => b.context)) === JSON.stringify(context.map((_, i) => i + 1)),
    "Incomplete contribution history."
  )
  /** @type {{revision:number, item:object}[]} */
  const inputs = batches.map(b => ({
    revision: b.revision,
    item: {
      ...(b.sources.length && { sources: b.sources.map(id => artifacts.get(id)) }),
      ...(b.context.length && {
        context: b.context.map(n => {
          const c = context[n - 1]
          check(c, "Missing context.")
          return { kind: c.kind, by: c.by, role: c.role, text: c.text }
        })
      })
    }
  }))
  for (const r of v3?.rulings ?? []) {
    if (r.action !== "answer" && r.action !== "correct") continue
    const citation = bundle.citations.find(c => c.revision === r.revision)
    check(!r.source || (citation && sha(citation.text) === citation.sha256), "Missing or changed cited passage.")
    inputs.push({
      revision: r.revision,
      item: {
        context: [{ kind: "note", by: r.by, role: r.role, text: r.words }],
        ...(citation && { sources: [{ name: "Cited passage", by: r.source?.by, text: citation.text }] })
      }
    })
  }
  const [first, ...later] = inputs
  check(
    first &&
      inputs.every((b, i) => b.revision > (inputs[i - 1]?.revision ?? 0) && b.revision <= bundle.record.revision),
    "Incorrect contribution order."
  )
  const source = await exchangeData(
    {
      participation: v3?.participation,
      ...first.item,
      followups: later.map(b => b.item)
    },
    hash
  )
  // Display the supplied reply next to the latest evidence it could have seen.
  // messages(exchange) removes all assistant turns before adapter execution.
  const turns = source.turns.flatMap((turn, i) => {
    const start = inputs[i]?.revision ?? Infinity
    const end = inputs[i + 1]?.revision ?? Infinity
    const replies = bundle.replies.filter(o => o.revision > start && o.revision < end)
    return [
      turn,
      ...replies.map(o => {
        check(
          o.revision <= bundle.record.revision &&
            v3?.outputs?.some(x => x.revision === o.revision && x.reply === o.artifact.id),
          "Reply is outside this reading."
        )
        return {
          role: /** @type {const} */ ("assistant"),
          text: material(o.artifact).text,
          id: "reply-" + o.revision,
          at: o.artifact.at
        }
      })
    ]
  })
  check(turns.length === inputs.length + bundle.replies.length, "A reply is missing its input.")
  return { ...source, turns }
}

/** @param {string} path @param {Options} options */
export async function fromArchive(path, options) {
  const raw = read(path)
  /** @type {Archive} */
  const bundle = json(raw)
  check(
    bundle?.format === "madewell.archive.v1" && bundle.kind === bundle.record?.kind,
    "Expected a Made Well archive."
  )
  const src = new URL("../../src/store.ts", import.meta.url)
  const { fingerprint } = await import((existsSync(src) ? src : new URL("../../dist/store.js", import.meta.url)).href)
  const { sha256, ...contents } = bundle
  check(fingerprint(contents) === sha256, "Archive digest mismatch. Export the selected revision again.")
  const hash = sha(raw)
  if (bundle.kind === "delivery") {
    // Hold out exactly the selected submission. Earlier evidence and the
    // assignment are inputs. A later approval or landing never enters a case.
    const {record,versions}=bundle
    const prior=versions.slice(0,-1)
    const opening=prior[0]?.data.opening
    const last=prior.at(-1)
    const phase=record.data.phase
    check(opening && last && record.data.event.authority==="submission" &&
      (!options.phase || options.phase===phase) && !options.leaf && (!options.mode||options.mode==="turns"),
      "Export the exact Delivery or Landing submission revision you want to evaluate.")
    check(versions.length===record.revision && fingerprint(record)===fingerprint(versions.at(-1)) &&
      versions.every((v,i)=>v.id===record.id && v.revision===i+1 &&
        v.data.previousHash===(i?fingerprint(versions[i-1]):undefined)), "Changed work history.")
    /** @param {Entry<"delivery">} row */
    const entry=row=>({
      revision:row.revision,phase:row.data.phase,state:row.data.state,
      ...row.data.event,evidence:row.data.event.evidence.map(proof=>{
        const a=bundle.artifacts.find(s=>s.id===proof.id && s.revision===proof.revision)
        check(a && a.data.sha256===proof.sha256,"Missing submission evidence.")
        return material(a)
      })
    })
    const current={assignment:opening.prepared.selection, prerequisites:opening.prepared.needs,
      criteria:opening.criteria,owner:last.data.owner,verifier:last.data.verifier,
      next:last.data.next,basis:last.data.basis,candidate:last.data.candidate,target:last.data.target,
      history:prior.map(entry)}
    /** @type {Turn[]} */
    const turns=[
      {role:"user",text:JSON.stringify(current),id:"basis",at:last.at},
      {role:"assistant",text:JSON.stringify(entry(record)),id:"control",at:record.at}
    ]
    const pinned = options["archived-method"] ? (phase==="delivery"?opening.method:opening.landing) : undefined
    if (options["archived-method"]) check(pinned?.length && !options.guide && !options.cartridge &&
      pinned.every(m=>sha(m.text)===m.sha256),"Select only an intact archived method.")
    return {source:{turns,sourceHash:hash,leaf:null,archive:{kind:bundle.kind,revision:record.revision,sha256,coverage:bundle.coverage}},
      phase,mode:"turns",pinned}
  }
  if (bundle.kind === "exchange") {
    // A return to a phase starts a new segment. Earlier and later segments
    // stay out of the selected case, even if they used the same cartridge.
    const boundaries = bundle.events.filter(e => e.data.method)
    const first = boundaries.findLast(e => !options.phase || e.data.phase === options.phase)
    check(first && !(options.leaf || (options.mode && options.mode !== "turns")), "Choose a recorded phase in turns mode.")
    const end = boundaries.find(e => e.revision > first.revision)?.revision ?? bundle.record.revision + 1
    const segment = bundle.turns.filter(t => t.revision > first.revision && t.revision < end)
    /** @type {Turn[]} */
    const turns = segment.map(({ revision, phase, by, artifact }) => {
      const event = bundle.events[revision - 1]
      check(phase === first.data.phase && event?.data.turn?.by === by &&
        event.data.turn.artifact.id === artifact.id && event.data.turn.sha256 === artifact.data.sha256,
        "Changed or missing recorded event.")
      return {role: by === "operator" ? "user" : "assistant", text: material(artifact).text, at: artifact.at, id: String(revision)}
    })
    check(turns.some(t=>t.role==="user"),"This phase has no recorded operator turn. Select an earlier revision.")
    const pinned = options["archived-method"] ? first.data.method : undefined
    if (options["archived-method"]) check(pinned?.length && !options.guide && !options.cartridge &&
      pinned.every(m=>sha(m.text)===m.sha256),"Select only an intact archived method.")
    return {
      source:{turns,sourceHash:hash,leaf:null,archive:{kind:bundle.kind,revision:bundle.record.revision,sha256,
        coverage:bundle.coverage,segment:first.revision}},
      phase:first.data.phase, mode:"turns", pinned
    }
  }
  const phase = options.phase ?? (bundle.kind === "inquiry" ? "explore" : "discovery")
  const mode = phase === "explore" ? "turns" : "exchange"
  check(
    !options.leaf &&
      (!options.mode || options.mode === mode) &&
      (phase === "discovery" || (phase === "explore" && bundle.kind === "inquiry")),
    "Choose a Discovery reading, artifact, inquiry, trace, authorized exchange or work submission."
  )
  /** @type {Source} */
  let source
  if (bundle.kind === "discovery") source = await discovery(bundle, hash)
  else if (bundle.kind === "artifact") source = await exchangeData({ sources: [material(bundle.record)] }, hash)
  else {
    check(bundle.kind === "inquiry" || bundle.kind === "trace", "Unsupported archive kind.")
    const passages = bundle.kind === "inquiry" ? bundle.passages : [{ trace: bundle.record, text: bundle.text }]
    const selected = passages.map(({ trace, text }, i) => {
      check(typeof text === "string" && sha(text) === trace.data.sha256, "Changed passage.")
      return { name: "Selected passage " + (i + 1), kind: "chat", text, by: trace.data.source.by }
    })
    if (phase === "explore") {
      /** @type {Turn[]} */
      const turns = selected.map(({ text, by }, i) => {
        check(
          by === "operator" || by === "guide",
          "A reference is neither participant. Use --phase discovery to retain all selected passages."
        )
        return { role: by === "operator" ? "user" : "assistant", text, id: String(i + 1), at: null }
      })
      check(
        turns.some(t => t.role === "user"),
        "No selected operator passage to replay."
      )
      source = { turns, sourceHash: hash, leaf: null }
    } else source = await exchangeData({ sources: selected }, hash)
  }
  source.archive = {
    kind: bundle.kind,
    revision: bundle.record.revision,
    sha256,
    coverage: bundle.coverage,
    ...(bundle.kind === "discovery" && { responses: bundle.responseCoverage })
  }
  // Old instructions are material unless the operator explicitly selects them.
  const pinned = !options["archived-method"] ? undefined
    : bundle.kind === "discovery" ? bundle.record.data.v3?.steps
    : bundle.kind === "inquiry" && phase === "explore" ? bundle.record.data.method : undefined
  if (options["archived-method"])
    check(
      pinned?.length &&
        !options.guide &&
        !options.cartridge &&
        pinned.every(s => typeof s.text === "string" && sha(s.text) === s.sha256),
      "Select only an intact pinned method from a Discovery or Explore archive."
    )
  return { source, phase, mode, pinned }
}
