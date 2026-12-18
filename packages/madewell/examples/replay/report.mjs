/** @import {Assessment, Column, Run, Review} from "./types.d.ts" */
import { existsSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { load, pair, summary } from "./case.mjs"
import { check, hashOf, json, read } from "./sources.mjs"

/** @param {unknown} value */
const esc = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
/** @param {string} s */
const short = (s) => s.slice(0, 10)
/** @param {string} text */
function passage(text, cls = "") {
  const full = `<pre class="${cls}">${esc(text)}</pre>`
  if (text.length < 4600) return full
  const lead = text.slice(0, 230).replace(/\s+\S*$/, "")
  return `<details><summary>${esc(lead)}… · Full text (${text.length.toLocaleString("en-US")} characters)</summary>${full}</details>`
}
/** @param {Run} run @returns {Column[]} */
function targets(run, showCase = false) {
  const { spec, inputs, events } = run
  const suffix = showCase ? " · Case " + short(run.digest) : ""
  return [
    ...spec.records.map((r) => ({ title: r.name, tag: "Recording · " + short(r.hash) + suffix, replies: r.replies })),
    ...spec.models.map((model) => ({
      title: model,
      tag: "Replay · " + short(spec.guide.systemHash) + " · " + spec.effort + suffix,
      replies: inputs.map((_, i) => {
        const calls = events.filter((e) => e.turn === i + 1 && e.model === model)
        const last = calls.at(-1)
        if (!last) return { stop: "unrun", text: "" }
        const attempts = calls.filter((e) => e.kind === "request").length
        if (last.kind === "request") return { stop: "interrupted", text: "", attempts }
        return { stop: last.status, text: last.text, attempts, usage: last.usage, ms: last.elapsedMs }
      })
    }))
  ]
}

/** @param {Column} column @param {number} i */
function answer(column, i) {
  const reply = column.replies[i]
  const state = reply?.stop ?? (reply ? "recorded" : "missing")
  const status = ["recorded", "stop"].includes(state) ? "" : " class=warn"
  const model = reply?.model ? [reply.provider, reply.model].filter(Boolean).join("/") : ""
  const words = reply?.text?.match(/\S+/gu)?.length ?? 0
  const questions = reply?.text?.match(/[?？]/gu)?.length ?? 0
  const info = [
    state,
    model,
    reply?.text && words + (words === 1 ? " word" : " words"),
    reply?.text && questions + (questions === 1 ? " question mark" : " question marks"),
    reply?.attempts && reply.attempts + " attempt(s)",
    reply?.ms != null && reply.ms + " ms",
    reply?.usage?.totalTokens != null && reply.usage.totalTokens + " tokens"
  ]
  return `<article><small>${esc(column.tag)}</small><h3>${esc(column.title)}</h3>
    <div${status}>${esc(info.filter(Boolean).join(" · "))}</div>
    ${reply?.text ? passage(reply.text) : ""}</article>`
}

/** @param {Run} run */
function evidence(run) {
  const s = summary(run)
  return `<details><summary>${esc(s.phase)} · ${esc(s.mode)} · instructions ${short(s.systemHash)}</summary>
  <pre>${esc(JSON.stringify(s, null, 2))}</pre><pre>${esc(run.spec.guide.system)}</pre></details>`
}

// A reviewer supplies the judgment. The runner checks what the candidate
// could have known, when, and whether each quotation belongs to that reply.
/** @param {Run[]} all @param {Assessment[]} values */
function assessmentCards(all, values) {
  check(Array.isArray(values) && values.length > 0, "Supply at least one assessment.")
  const seen = new Set()
  return values.map((item) => {
    const run = all.find((r) => r.digest === item?.caseHash)
    check(run && run.spec.guide.mode === "exchange", "Assess only the selected Discovery exchange cases.")
    const col = targets(run).find((c) => c.title === item.candidate)
    const id = run.digest + "/" + item.candidate
    check(col && !seen.has(id), "Select one known candidate per case and assessment.")
    seen.add(id)
    const completed = col.replies.map((r) =>
      r && (!r.stop || r.stop === "stop") && r.text.trim() ? r.text : undefined)
    const axes = /** @type {const} */ (["extraction", "elicitation", "integration"])
    const body = axes.map((axis) => {
      const mark = item[axis]
      const later = axis === "integration"
      if (later && !completed[1]) {
        check(mark === null, "Integration is unobserved without a completed follow-up.")
        return "<h4>Integration</h4><p>Unobserved · no completed follow-up</p>"
      }
      check(mark && ["pass", "partial", "miss"].includes(mark.rating) &&
        typeof mark.why === "string" && mark.why.trim(), "Supply a rating and rationale for each observed axis.")
      const { turn, quote } = mark
      check(Number.isInteger(turn) && (later ? turn > 1 : turn === 1) && turn <= run.inputs.length &&
        completed.slice(0, turn).every(Boolean) && typeof quote === "string" && quote.trim() &&
        completed[turn - 1]?.includes(quote), "Cite exact words from a completed reply at the right point in the exchange.")
      const title = axis.charAt(0).toUpperCase() + axis.slice(1)
      return `<h4>${title} · ${mark.rating}</h4><p>${esc(mark.why)}</p>
        <a href="#turn-${turn}">Reply ${turn}</a> · “${esc(quote)}”`
    })
    return `<article><small>Case ${short(run.digest)}</small><h3>${esc(item.candidate)}</h3>${body.join("")}</article>`
  }).join("")
}

// Notes are an inspection layer only. Neither the case nor a model sees them.
/** @param {string|undefined} file @param {Run[]} all @returns {Review|undefined} */
function annotations(file, all) {
  if (!file) return
  const value = json(read(file))
  /** @param {unknown} v */
  const text = (v) => typeof v === "string" && v.trim().length > 0
  check(
    hashOf(value.cases ?? []) === hashOf(all.map((r) => r.digest)),
    "Review belongs to different cases or a different comparison order."
  )
  check(
    [value.by, value.title, value.summary].every(text) && Array.isArray(value.notes),
    "Review needs by, title, summary and notes."
  )
  const first = all[0]
  check(first, "Review needs a case.")
  for (const note of value.notes) {
    check(
      Number.isInteger(note.turn) &&
        note.turn > 0 &&
        note.turn <= first.inputs.length &&
        text(note.title) &&
        text(note.text) &&
        (note.dependent == null || typeof note.dependent === "boolean"),
      "Invalid review entry."
    )
  }
  return value
}

/** @param {Run} run @param {string[]} [others] @param {string} [reviewFile] */
export function report(run, others = [], reviewFile) {
  const all = [run, ...others.map(load)]
  const { spec, inputs, dir } = run
  for (const r of all)
    check(
      r.spec.inputsHash === spec.inputsHash && r.spec.guide.mode === spec.guide.mode,
      "Compare only identical inputs in the same mode."
    )
  const isReading = spec.guide.mode === "reading"
  const exchange = spec.guide.mode === "exchange"
  const review = annotations(reviewFile, all)
  const cards = review?.assessments === undefined ? "" : assessmentCards(all, review.assessments)
  const originals = new Map()
  if (!isReading)
    for (const r of all) {
      const source = r.spec.source
      if (!source.turns.some((t) => t.role === "assistant")) continue
      const key = hashOf(source.turns.map((t) => [t.role, t.id, t.text]))
      const tag = source.archive ? "Supplied passages · " : "Recorded · "
      originals.set(key, { title: "Original", tag: tag + short(source.sourceHash), replies: pair(source) })
    }
  const cols = [...originals.values(), ...all.flatMap((r) => targets(r, all.length > 1))]
  const title = review ? esc(review.title) : exchange ? "Participatory Discovery" : isReading ? "Blind reading" : "Conversation replay"
  const intro = exchange
    ? "Read the initial material before opening the later contributions. Each candidate sees only the evidence available at that turn and its own prior replies."
    : isReading
    ? "Each reader receives the full visible exchange as historical evidence. Ground is skipped."
    : "Each model sees only the next user turn and its own earlier exchange. Later prompts may refer to the original answers. A recorded reaction belongs only to that original exchange."
  const html = `<!doctype html><html lang=en><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
  <title>${title} · Made Well</title><style>
  *{box-sizing:border-box}html{scroll-padding-top:1.5em}body{background:#faf9f4;color:#163d34;margin:auto;width:min(94%,1440px);font:16px/1.5 system-ui,sans-serif;padding:2em 0 4em}
  header,footer{display:flex;justify-content:space-between;gap:1em;flex-wrap:wrap;align-items:center}
  header{border-bottom:1px solid #adc6ba;padding-bottom:1em}small,header,footer{font:12px/1.5 ui-monospace,monospace;color:#375b54}
  h1,h2{font:normal clamp(28px,4vw,52px)/1.05 Georgia,serif;letter-spacing:-.035em;margin:.72em 0 .42em}
  h2{font-size:28px}h3{margin:.25em 0}p{max-width:78ch}a,summary{color:#066554;text-underline-offset:.22em}summary{cursor:pointer;font-weight:550}
  nav{display:flex;gap:.4em;flex-wrap:wrap;margin:1.3em 0}nav a{background:#e2eee6;padding:9px 15px;text-decoration:none;border-radius:5px}
  nav a:hover,a:focus-visible{background:#124d42;color:white}
  section{margin:2.5em 0}section:target h2{color:#9c4319}
  pre,code{font:inherit;white-space:pre-wrap;overflow-wrap:anywhere;word-break:normal;margin:.55em 0}
  details{margin:.8em 0}details pre{font:14px/1.55 ui-monospace,monospace}header,article{overflow-wrap:anywhere}
  .user{max-width:89ch;padding-left:1em;border-left:3px solid #477b68;margin-bottom:1.3em}
  .answers{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,28em),1fr));gap:14px}
  article{padding:clamp(12px,2vw,22px);border:1px solid #d3ded5;background:white;border-radius:9px;min-width:0}
  article div{font-size:.84em;color:#426258;margin-bottom:1.1em}article .warn{color:#953f14;font-weight:600}
  aside{padding:1em 1.3em;background:#e6f0e9;border-radius:8px;margin:.7em 0 1.25em;max-width:85ch}aside p{white-space:pre-wrap;margin:.4em 0}
  .lede{font:normal clamp(19px,2vw,25px)/1.4 Georgia,serif;max-width:66ch;white-space:pre-wrap}
  .caution{color:#803909;font-weight:600;font-size:.85em}
  footer{margin-top:1em}@media print{body{width:auto}nav,footer{display:none}.answers{display:block}h2,h3,summary{break-after:avoid}}
  </style><header id=top><b>MADE WELL / EVALUATION</b><span>${esc(spec.prepared.slice(0, 10))} · ${short(spec.inputsHash)}</span></header>
  <h1>${title}</h1>${review ? `<small>Review by ${esc(review.by)}</small><p class=lede>${esc(review.summary)}</p>` : ""}
  <p>${intro}</p>
  ${all.map(({spec:{source:{archive}}}) => archive
    ? `<p class=caution>Saved ${esc(archive.kind)} @${esc(archive.revision)} · ${esc(archive.coverage.replaceAll("_"," "))}${archive.responses ? " · " + esc(archive.responses.replaceAll("_"," ")) : ""}. Only explicitly submitted material is available. Gaps remain unknown.</p>`
    : "").join("")}
  <p>${exchange
    ? "Assess independent extraction, the value and timing of a question or silence, and integration of later evidence separately. A supplied correction cannot prove that a question elicited it."
    : "Word and question counts are prompts for review. Read the exchange before judging whether the guide left room to think."}</p>
  ${all.map(evidence).join("")}
  ${cards ? `<details><summary>Reviewer assessments by candidate</summary><div class=answers>${cards}</div></details>` : ""}
  <nav aria-label="Inputs">${inputs.map((_, i) => `<a href="#turn-${i + 1}">${i + 1}</a>`).join("")}</nav>
  ${inputs
    .map(
      (input, i) => `<section id="turn-${i + 1}"><h2>${isReading ? "Source" : exchange ? (i ? "Contribution " + (i + 1) : "Initial material") : "Turn " + (i + 1)}</h2>
  ${
    review
      ? review.notes
          .filter((n) => n.turn === i + 1)
          .map(
            (n) =>
              `<aside><h3>${esc(n.title)}</h3><p>${esc(n.text)}</p>${n.dependent ? "<div class=caution>This turn refers to an earlier original reply. Check whether the premise still holds in each replay.</div>" : ""}</aside>`
          )
          .join("")
      : ""
  }
  ${
    isReading
      ? "<details><summary>Read the evidence</summary>" +
        spec.source.turns
          .map((t, n) => "<h3>" + (n + 1) + " · " + esc(t.role) + "</h3><pre>" + esc(t.text) + "</pre>")
          .join("") +
        "</details>"
      : passage(exchange ? JSON.stringify(json(input), null, 2) : input, "user")
  }
  <div class=answers>${cols.map((c) => answer(c, i)).join("")}</div>
  <footer><a href="#top">All inputs</a>${i + 1 < inputs.length ? `<a href="#turn-${i + 2}">Next turn →</a>` : ""}</footer></section>`
    )
    .join("")}
  ${review?.next ? `<aside><h2>What I would test next</h2><p>${esc(review.next)}</p></aside>` : ""}</html>`
  const path = join(dir, "report-" + short(hashOf(html)) + ".html")
  if (existsSync(path)) check(read(path) === html, "Report file changed.")
  else writeFileSync(path, html, { flag: "wx", mode: 0o600 })
  return path
}
