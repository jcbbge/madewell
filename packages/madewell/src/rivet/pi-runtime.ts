// docs/pi-workunits.md links to the Executor host and Rivet lifecycle contracts.
import { bridge, type Session } from "../executor.ts"
import { type WorkHost, type WorkPi, type Skill } from "../pi-work.ts"
import type { Ref } from "../contract.ts"
import type { Assignment, Runtime, Scope } from "./work-unit.ts"

type Gateway = ReturnType<typeof bridge>
type PhaseMethod<K extends Skill> = (
  job: Assignment & { skill: K },
  children: Pick<Scope, "started" | "stopped">
) => Promise<Ref>

// Each provider call is scoped to an attempt, including after a process restart.
// Providers must recover or reject an outstanding effect before another acquire.
export type PiProvider = Pick<Runtime, "catalog" | "read" | "admitted" | "recovered"> & {
  member(): Promise<Session>
  acquire(job: Assignment, gateway: Gateway["tools"]):
    Promise<{ pi: WorkPi, host: WorkHost, methods: Partial<{ [K in Skill]: PhaseMethod<K> }> }>
  destroy(attempt: string): Promise<void>
  absent(attempt: string): Promise<boolean>
}

/** No global execution lock. Pending approvals and local gateway resources
 * belong only to the assignment that obtained them. */
export function piRuntime(provider: PiProvider): Runtime {
  const owned = new Map<string, Gateway>()
  return {
    catalog: provider.catalog,
    read: (id, revision) => provider.read(id, revision),
    admitted: (unit, skill) => provider.admitted(unit, skill),
    recovered: attempt => provider.recovered(attempt),
    async provision(job) {
      if (owned.has(job.attempt)) throw new Error("Duplicate phase allocation")
      const gateway = bridge(() => provider.member())
      owned.set(job.attempt, gateway)
      const agent = await provider.acquire(job, gateway.tools)
      return {
        pi: agent.pi, host: agent.host,
        async perform(current, children) {
          if (current.attempt !== job.attempt || current.skill !== job.skill)
            throw new Error("Wrong method assignment")
          const run = agent.methods[current.skill] as PhaseMethod<Skill> | undefined
          if (!run) throw new Error("Assigned phase method is absent")
          return run(current, children)
        }
      }
    },
    async reap(attempt) {
      const gateway = owned.get(attempt)
      if (gateway) {
        await gateway.close()
        owned.delete(attempt)
      }
      await provider.destroy(attempt)
    },
    async absent(attempt) {
      return !owned.has(attempt) && await provider.absent(attempt)
    }
  }
}
