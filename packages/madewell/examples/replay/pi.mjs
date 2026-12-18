// A local Pi SDK is optional. No shell, RPC slash commands, extensions, project
// context, tool definitions, or credentials in the transcript.
import { pathToFileURL } from "node:url"
import { join, resolve } from "node:path"
import { check, json, read } from "./sources.mjs"

/** @param {string} root @returns {Promise<import("./types.d.ts").Adapter>} */
export async function piAdapter(root) {
  const dir = resolve(root)
  const pkg = json(read(join(dir, "package.json")))
  check(pkg.name === "@earendil-works/pi-coding-agent", "Pass the installed Pi SDK package directory to --pi.")
  const { ModelRuntime } = await import(pathToFileURL(join(dir, pkg.main)).href)
  const runtime = await ModelRuntime.create({ allowModelNetwork: false, refreshOnCreate: false })
  return {
    name: pkg.name + "@" + pkg.version,
    async reply({ model: target, sessionId, system, history, effort, maxOutput, signal, timeoutMs }) {
      const [provider, ...parts] = target.split("/")
      const model = runtime.getModel(provider, parts.join("/"))
      if (!model || model.provider !== provider || model.id !== parts.join("/")) return { status: "unknown_model" }
      const messages = history.map(({ role, text, at }) => {
        const timestamp = Date.parse(at)
        if (role === "user") return { role, content: text, timestamp }
        // Only visible replies are replayed, even after a local process restart.
        return {
          role,
          content: [{ type: "text", text }],
          timestamp,
          provider,
          model: model.id,
          api: model.api,
          stopReason: "stop",
          usage: {
            input: 0,
            output: 0,
            cacheRead: 0,
            cacheWrite: 0,
            totalTokens: 0,
            cost: { total: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
          }
        }
      })
      /** @type {{provider:string,model:string,content:{type:string,text?:string}[],stopReason:string,errorMessage?:string,usage:import("./types.d.ts").Return["usage"]}} */
      const answer = await runtime.completeSimple(
        model,
        { systemPrompt: system, messages, tools: [] },
        { sessionId, reasoning: effort, maxTokens: maxOutput, maxRetries: 0, signal, timeoutMs }
      )
      if (answer.provider !== provider || answer.model !== model.id) return { status: "model_mismatch" }
      if (answer.stopReason === "error") {
        const failure = answer.errorMessage ?? ""
        const status = /MissingSessionID/.test(failure) ? "missing_session" :
          /^429\b/.test(failure) ? "rate_limited" : /^40[13]\b/.test(failure) ? "auth_unavailable" : "error"
        return { status, usage: answer.usage }
      }
      const text = answer.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("")
      const status = answer.content.some((b) => b.type === "toolCall") ? "tool_request" : answer.stopReason
      return { status, text, usage: answer.usage }
    }
  }
}
