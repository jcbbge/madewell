// Dedicated host process. The test restarts the entire registry and Engine
// against the same temporary home, with no in-process state carried forward.
import { once } from "node:events"
import { registry } from "../../src/rivet/index.ts"

const [project, enginePort, httpPort] = process.argv.slice(2)
const host = registry(project!, process.env.TEST_SECRET!, {
  startEngine: true, startServices: false, engineHost: "127.0.0.1", enginePort: Number(enginePort),
  httpHost: "127.0.0.1", httpPort: Number(httpPort), logging: { level: "error" }
})
try {
  await host.startAndWait()
  process.on("message", (message: string) => {
    if (message === "count") process.send!(host.activeActorCount())
  })
  const done = once(process, "disconnect")
  process.send!("ready")
  await done
} finally {
  await host.shutdown()
}
// RivetKit's native callbacks can outlive the registry's graceful drain.
process.exit(process.exitCode ?? 0)
