// Decisions run without an approval pause (Josh, 2026-12-28).
// Normal agent, observer and standalone MCP access never includes these actions.
export const decisions = ["rule", "select", "decide", "deliver", "land"] as const
export type Decision = typeof decisions[number]
export const isDecision = (name: string): name is Decision => decisions.some(op => op === name)
export const reads = ["list", "get", "archive", "archive_page", "prepare", "read", "ground", "brief", "inbox", "explore_view"] as const
export const edits = ["explore", "explore_control", "explore_append", "discovery", "review", "amend", "revise", "submit", "plan", "agenda"] as const
export const isRead = (name: string) => name === "poll" || reads.some(op => op === name)
export const mayEdit = (name: string) => name === "capture" || edits.some(op => op === name)
