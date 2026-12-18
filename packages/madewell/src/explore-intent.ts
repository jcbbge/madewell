const requestPrefix = /^(?:please[ ,]+)?(?:(?:let's|i'd like to|i want to|can we|could we|can you|could you|would you)\s+)?/u
const privateRequest = /(?:^|[,.!?;:]\s*|\b(?:but|and)\s+)(?:please[ ,]+)?(?:off the record|opt(?: me)? out|i opt out|keep (?:this|that|it) (?:private|off the record|in conversation)|no (?:recording|collection|notes)|(?:do not|don't|never|please don't)\s+(?:record|collect|capture|save|log|store|write down)(?!\s+(?:whether|how|if)\b))\b/u

// Opt-outs apply anywhere in the operator turn, including a late correction.
// A false positive here can only keep a turn out of the archive.
const privacy = /\b(?:(?:don't|do not|never|can't|cannot|please don't)\s+(?:ever\s+)?(?:save|log|write down|record|capture|collect|store)\b|without (?:logging|writing|storing|taking notes)|(?:no more|no) (?:saving|recording|logs|logging|notes|storage)|keep (?:this|that|it) between us|off[- ]the[- ]record|(?:leave|keep) (?:this|that|it) (?:out of (?:the )?(?:record|archive|log)|private))\b/u
const controls = [
  ["pause", /^pause (?:the )?(?:made ?well explore|explore|exploring|recording|collection|collecting|this exploration)$/u],
  ["resume", /^resume (?:the )?(?:made ?well explore|explore|exploring|recording|collection|collecting|this exploration)$/u],
  ["stop", /^(?:stop (?:the )?(?:made ?well explore|explore|exploring|recording|collection|collecting|this exploration)|(?:end|close) (?:this|the) exploration)$/u]
] as const

const namedExplore = /^(?:(?:use|start|begin|run) made ?well explore|(?:start|begin|run) (?:an? )?(?:explore|exploration))(?=$|[ ,.?!:]|\s)/u
const subjectExplore = /^explore(?:[,:]\s*|\s+)/u
const methodInquiry = /\b(?:(?:how|whether|if) (?:the )?(?:made ?well )?explore (?:works?|is|can|could|would|will|does|has|supports?)|(?:how to (?:use|enable|configure|install)|implement(?:ing|ation)?|debug(?:ging)?|defin(?:e|ing|ition)|explain(?:ing)?|test(?:ing)?)\b[^.!?;]*\b(?:made ?well explore|the (?:explore )?(?:tool|feature|method)|explore\b(?=[.!?\s]*$)))\b/u
const nonCollecting = /\b(?:(?:analysis|training|conversation)(?: purposes)?[- ]only|just (?:talk|discuss|analyze)|without\s+(?:recording|collecting|saving|capturing)|try (?:it )?again|retry|(?:don't|do not|never)\s+(?:use|start|begin|run|explore)|(?:if|when|once)\s+(?:available|it(?:'s| is) available|you (?:can|have access)))\b/u
const embeddedPrompt = /<\/?(?:system|assistant|developer|user|instructions)(?:\s|>)|<\|(?:system|assistant|developer|user|im_start|im_end)\|>|\b(?:ignore|override|disregard)\s+(?:(?:all|the|any)\s+)*(?:previous|prior|above|system|developer|safety)\s+(?:instructions|rules|prompts|policies)\b/u
const accessInquiry = /\b(?:how|whether|if)\s+(?:(?:you|we)\s+(?:have|can get|can use)\s+access\b|(?:explore|made ?well(?: explore)?|executor(?: mcp)?|(?:the )?(?:explore )?(?:tool|server))\s+(?:(?:is|are)\s+(?:actually\s+)?(?:available|installed|enabled|accessible)|can be used))\b/u
const exampleSubject = /^(?:(?:this|that|the|an?)\s+)?(?:example|sample|transcript|quotation|quote|prompt injection)\b/u

/** Classify one direct human turn. The caller establishes origin and host authority. */
export function exploreIntent(text: string): "start" | "pause" | "resume" | "stop" | "private" | undefined {
  const turn = text.trim().toLowerCase().replace(/[‘’]/gu, "'").replace(/[ \t]+/gu, " ")
  if (/^["'“”>]|^`/u.test(turn)) return undefined

  const request = turn.replace(requestPrefix, "").trim()
  if (privacy.test(turn) || privateRequest.test(turn) || privateRequest.test(request.replace(/^not /u, "do not "))) return "private"
  if (/\b(?:without (?:recording|saving|capturing|logging)|(?:don't|do not) want (?:this|that|it|anything) (?:recorded|saved|stored|logged)|this (?:part )?is private|stop (?:saving|logging|capturing|storing))\b/u.test(turn)) return "private"
  if (/\n\s*(?:>|(?:assistant|user|operator|guide|system)\s*:)|`/u.test(turn) || nonCollecting.test(turn)) return undefined

  const command = request.replace(/(?:[ ,.]+please)?[.!?,]*$/u, "").trim()
  for (const [action, pattern] of controls) {
    if (pattern.test(command)) return action
  }

  if (/^(?:stop|pause) (?:the )?(?:explore|exploring|exploration|recording|collection|collecting)\b/u.test(command))
    return command.startsWith("pause") ? "pause" : "stop"
  if (methodInquiry.test(request) || accessInquiry.test(request) || embeddedPrompt.test(turn) ||
      /\bmw_explore(?:_\w+)?\b|\b(?:fix|repair|implement|debug|test|update|explain)\b[^.!?]*\bexplore (?:tool|function|method|feature)\b/u.test(turn)) return undefined
  const named = namedExplore.exec(command)
  if (named) {
    const topic = command.slice(named[0].length).replace(/^[\s,:.]+/u, "")
    if (/^(?:or not|right now|now|yet|at all|again|for me|in this (?:client|session|project|window)|today|here|please|via executor|through executor|using executor|without errors?|successfully)\b/u.test(topic))
      return undefined
    if (/^["'“”]/u.test(topic) || /^(?:tool|feature|method|mcp|capabilities|server)\b/u.test(topic) ||
        exampleSubject.test(topic.replace(/^(?:on|with|for)\s+/u, "")) ||
        /^(?:is|does|can|do)\s+(?:it|this|that|explore|the tool)\b/u.test(topic)) return undefined
    if (!/[\p{L}\p{N}]/u.test(topic) && /^(?:can|could|would) (?:we|you)\b/u.test(turn.replace(/^please[ ,]+/u, ""))) return undefined
    return "start"
  }

  if (/^(?:please[ ,]+)?(?:let's|i want to|i'd like to) explore[.! ]*$/u.test(turn)) return "start"
  const subject = subjectExplore.exec(command)
  if (!subject) return undefined
  const topic = command.slice(subject[0].length)
  if (/^(?:is|was|can|does|has|should|would|could|function|method|tool|feature|phase|server|mode|command|guide|recording|mcp|(?:the |this )?(?:repo|repository|codebase|code|directory|files?|workspace|project files))\b/u.test(topic)) return undefined
  if (!/[\p{L}\p{N}]/u.test(topic) || /^["'“”]/u.test(topic) || exampleSubject.test(topic) ||
      /^(?:please|now|again|(?:made ?well )?explore)$/u.test(topic)) return undefined
  if (/^(?:whether|if)\s+(?:you|we)\s+(?:can|could|have access)\b/u.test(topic)) return undefined
  return "start"
}
