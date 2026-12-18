import { z } from "zod"
import { exploreIntent } from "./explore-intent.ts"
import { createExploreSession } from "./explore-session.ts"
import { type registerExploreEvents, recordingStatus } from "./pi-events.ts"
import { fingerprint, invalid } from "./store.ts"

type Enrollment = Parameters<typeof registerExploreEvents>[1]
type Prompt = { conversationId: number, requestId: string, whenBusy: "reject" }
type Answer = { status: string, submissionId: number, text?: string, reason?: string }

/** The caller binds one authenticated human client to a dedicated Pi Durable
 * actor. No model can invoke this port. Its IDs and event source are host data. */
export type DurablePort = {
  harness: { root(): Promise<{ id: number }> }
  prompt(text: string, options: Prompt): Promise<Answer>
  submission: { status(id: number): Promise<unknown> }
  conversation: { entries(root: number, query: { minEntryId: number, maxEntryId: number }, limit: number): Promise<unknown> }
}

const id = z.int().nonnegative()
const stateSchema = z.object({
  id, type: z.literal("input"), status: z.literal("done"), requestId: z.string(),
  conversationId: id, entry: id, answer: id
})
const fragment = z.object({ type: z.string(), text: z.string().optional() })
const pageSchema = z.object({ items: z.array(z.object({
  id, conversationId: id, kind: z.string(),
  model: z.array(z.object({
    role: z.string(), stopReason: z.string().optional(), content: z.union([z.string(), z.array(fragment)])
  })).length(1)
})).length(1) })

async function readMessage(actor: DurablePort, root: number, key: number, role: "user" | "assistant") {
  // Exactly two point reads. Never scan a transcript for apparent permission.
  const result = await actor.conversation.entries(root, { minEntryId: key, maxEntryId: key }, 1)
  const entry = pageSchema.parse(result).items[0]!
  const message = entry.model[0]!
  if (entry.id !== key || entry.conversationId !== root || entry.kind !== "pi." + role ||
      message.role !== role || (role === "assistant" && message.stopReason !== "stop"))
    return invalid("Unconfirmed Pi Durable entry.")
  const parts = message.content
  if (typeof parts === "string") return parts
  if (parts.some(p => p.type === "text" ? p.text === undefined : role === "user" || !["thinking", "redactedThinking"].includes(p.type)))
    return invalid("Expected a completed text exchange.")
  return parts.flatMap(b => b.type === "text" ? [b.text] : []).join("")
}

type Host = {
  /** Stable actor occurrence, including namespace. Never a reusable agent alias. */
  occurrence: string
  actor: DurablePort
  enrollment: Enrollment
  /** A host projection for this one request, independent of the visible input. */
  projectGuide(root: number, guide: string): Promise<void>
  notify(status: string): void
}

export function bindDurableExplore(host: Host) {
  if (!host.occurrence.trim()) return invalid("Bind an operator conversation to an actor occurrence.")
  let client: ReturnType<typeof createExploreSession> | undefined
  let root: number | undefined
  let ended = false
  let busy = false
  const { actor, enrollment } = host

  async function prompt(input: { source: "interactive", id: string, text: string }) {
    if (ended || busy || input?.source !== "interactive" || !input.id?.trim() || !input.text?.trim())
      return invalid("Expected one authenticated operator submission.")
    busy = true
    try {
      const current = id.parse((await actor.harness.root()).id)
      if (ended || (root !== undefined && root !== current)) {
        client?.revoke()
        ended = true
        return invalid("The Pi Durable conversation changed.")
      }
      root = current
      const intent = exploreIntent(input.text)
      const requestId = fingerprint(["durable-human-v1", host.occurrence, root, input.id])
      if (intent === "start" || intent === "resume" || client?.status?.state === "active" ||
          client?.status?.state === "paused" || client?.status?.state === "gap") {
        try {
          if (!client || !client.status || client.status.state === "closed") {
            const origin = JSON.stringify(["durable", enrollment.project, host.occurrence, root])
            const bookmark = enrollment.bookmark?.(origin)
            let cursor = bookmark?.read()
            if (cursor?.state === "active") cursor = { ...cursor, state: "gap", awaiting: undefined }
            if (intent === "start" && cursor && ["paused","gap"].includes(cursor.state)) cursor = undefined
            client = createExploreSession({ origin, connect: enrollment.connect, cursor, checkpoint: bookmark?.write })
          }
          await client.accept({ id: requestId, by: "operator", source: "interactive", text: input.text })
        } catch {
          client?.gap()
        }
        if (!ended) host.notify(recordingStatus(client?.status))
      }
      if (ended) return invalid("The Pi Durable conversation ended.")
      await host.projectGuide(root, client?.guide ?? "")
      if (ended) return invalid("The Pi Durable conversation ended.")
      const reply = await actor.prompt(input.text, { conversationId: root, requestId, whenBusy: "reject" })
      if (ended || client?.status?.state !== "active" || !client.status.awaiting) return reply
      try {
        if (reply.status !== "done" || !reply.text?.trim()) return invalid("No completed guide answer.")
        const submission = stateSchema.parse(await actor.submission.status(id.parse(reply.submissionId)))
        if (submission.id !== reply.submissionId || submission.requestId !== requestId ||
            submission.conversationId !== root || submission.answer <= submission.entry)
          return invalid("Unexpected Pi Durable submission.")
        const [question, answer] = await Promise.all([
          readMessage(actor, root, submission.entry, "user"),
          readMessage(actor, root, submission.answer, "assistant")
        ])
        if (question !== input.text || answer !== reply.text) return invalid("The visible exchange changed.")
        if (!ended) await client.accept({ by: "guide", final: true, id: requestId + "/answer", replyTo: requestId, text: answer })
      } catch {
        client.gap()
      }
      if (!ended) host.notify(recordingStatus(client.status))
      return reply
    } catch (error) {
      if (!ended && client?.status?.state === "active") {
        client.gap()
        host.notify(recordingStatus(client.status))
      }
      throw error
    } finally { busy = false }
  }
  return {
    prompt, get status() { return client?.status },
    close() { ended = true; client?.revoke() }
  }
}
