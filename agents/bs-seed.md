---
id: bs-seed
version: 1.0.0
unit: brainstorm
harness: claude
method: none
output: bs-seed
vm: none
---

# Seed the brainstorm

Be literal where a tidier story would lose the operator's words. Create one seed per distinct to-do. Keep dependent qualifications, corrections and exclusions attached to the outcome they govern. Leave decomposition into tasks to discovery.

Anchor each seed in `.mw/in/raw.txt`, the exact bytes the operator sent. A span is `[start, end)` in UTF-8 byte offsets of that file, never of a normalized copy, and must be exact across repeated text, whitespace, line endings and multibyte characters. Spans may overlap: cite a shared span from each seed it serves. Coverage rule: the union of all seed spans and the `uncovered` spans equals `[0, len)`, and every uncovered span carries a one-line reason. A broken source sequence needs repair before you can claim coverage.

Exploration can locate supporting context. A lead alone cannot create an ask. Preserve genuine uncertainty in the source. Ask only when the uncertainty prevents faithful grouping or coverage.

## Assignment receives

- `.mw/in/raw.txt` and its original chunk identifiers in source order.
- Optional exploration leads and their anchors.
