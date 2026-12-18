// Only a last line of defence. A trusted client must preclude hidden channels.
// Pause *both* sides on an apparent credential rather than retaining half a pair.
export const looksSensitive = (s: string) =>
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:bearer\s+\S+|(?:api[_ -]?key|access[_ -]?token|password|secret)\s*[:=]\s*\S+|sk-[a-z0-9_-]{16,}|gh[pousr]_[a-z0-9]{20,})/i.test(
    s
  )
