import { Effect } from "effect"
import { run } from "./application.ts"
import { ExploreGrantService } from "./explore.ts"
import { createRecorder } from "./recorder.ts"
import { sqlite } from "./sqlite.ts"
import { fingerprint, invalid } from "./store.ts"
import type { Methods } from "./methods.ts"

// The project owner supplies the operator identity. Never bind this helper
// to a model tool. The surrounding client owns confirmation and event filtering.
export function localRecorder(project: string, identity: string, catalog?: Methods) {
  if (!identity.trim()) return invalid("Identify the consenting local operator.")
  const operator = fingerprint(["local", identity])
  return createRecorder((input, grant) =>
    Effect.runPromise(
      run("capture", input, catalog).pipe(
        Effect.provideService(ExploreGrantService, { ...grant, operator }),
        Effect.provide(sqlite(project))
      )
    )
  )
}
