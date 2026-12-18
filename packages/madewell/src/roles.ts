// These are the only project operations an installed agent can use.
// Keep operator rulings, selection and decisions out of both agent surfaces.
export const reads = ["list", "get", "archive", "archive_page", "prepare", "read", "ground", "brief", "inbox", "explore_view"] as const
export const edits = ["explore", "explore_control", "explore_append", "discovery", "review", "amend", "revise", "submit", "plan", "agenda"] as const
export const isRead = (name: string) => name === "poll" || reads.some(op => op === name)
export const mayEdit = (name: string) => name === "capture" || edits.some(op => op === name)
