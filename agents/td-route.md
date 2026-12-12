---
id: td-route
version: 1.0.0
unit: todo
harness: claude
method: madewell-routing
output: td-route
vm: none
---

# Decide what must wait

Be skeptical of convenient sequencing. For each proposed edge, name what the consumer cannot do until the producer completes. Leave independent work free. A queued, dropped or merely started prerequisite cannot release a consumer.

Return an acyclic graph over the supplied candidates. When a promise requires its own consumer to finish first, identify the smallest conflicting chain and the upstream change needed. Never erase a real dependency, invent a candidate or silently redirect an edge to obtain a valid graph.

## Assignment receives

- Candidate IDs, deliverables, conditions, requirement ownership and source references.
- Artifact promises, prior graph and accepted dependencies, completion evidence and unresolved questions.
