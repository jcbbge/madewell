import { closeSync, constants, fstatSync, openSync, readFileSync } from "node:fs"
import { Layer } from "effect"
import { trustedHosts } from "../consent.ts"
import { methods } from "../methods.ts"
import { readScope } from "../inspect.ts"
import { invalid, Store } from "../store.ts"
import { registry } from "./actors.ts"
import { connect, rivet, type RivetOptions } from "./index.ts"
import { listen } from "./http.ts"
import type { Role } from "./access.ts"

export function required(name: string) {
  const value = process.env[name]
  if (!value) return invalid("Missing " + name + ".", "Check the private shared-service configuration.")
  return value
}

export function secretFile(name: string) {
  const file = openSync(required(name), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info = fstatSync(file)
    if (!info.isFile() || info.size > 4096 || info.nlink !== 1 || (info.mode & 0o077) !== 0 ||
        (process.getuid && info.uid !== process.getuid())) invalid("Use a private file for " + name + ".")
    return readFileSync(file, "utf8").trim()
  } finally {
    closeSync(file)
  }
}

export function configuration(project: string, role: Role): RivetOptions {
  const endpoint = required("RIVET_ENDPOINT")
  const address = new URL(endpoint)
  if ((address.protocol !== "https:" && !(address.protocol === "http:" &&
      ["127.0.0.1", "[::1]", "localhost"].includes(address.hostname))) || address.username || address.password) {
    invalid("Use a secure Rivet endpoint or a loopback connection. Supply credentials separately.")
  }
  return { project, role, secret: secretFile("MW_RIVET_SECRET_FILE"), client: {
    endpoint, token: required("RIVET_TOKEN"), namespace: required("RIVET_NAMESPACE"),
    poolName: required("RIVET_POOL")
  } }
}

export function operatorStore(project: string) {
  return rivet(configuration(project, "operator"))
}

export async function serve(project: string, readOnly: boolean, cartridge?: string, scope?: string) {
  const options = configuration(project, readOnly ? "observer" : "agent")
  const token = secretFile("MW_MCP_TOKEN_FILE")
  const hostPolicy = trustedHosts(project, process.env.MW_EXPLORE_HOSTS_FILE
    ? JSON.parse(secretFile("MW_EXPLORE_HOSTS_FILE")) : [])
  if (token === options.secret || token === options.client.token || options.secret === options.client.token) invalid("Use separate gateway and actor credentials.")
  const { endpoint, token: engineToken, namespace, poolName } = options.client
  const host = registry(project, options.secret, {
    endpoint, namespace, token: engineToken, node: { poolName },
    httpHost: "127.0.0.1", httpPort: Number(process.env.MW_REGISTRY_PORT ?? 6481),
    startEngine: false, startServices: false, shutdown: { disableSignalHandlers: true },
    logging: { level: "warn" }
  })
  const connection = connect(options)
  let http: Awaited<ReturnType<typeof listen>> | undefined
  try {
    await host.startAndWait()
    http = await listen({
      storage: Layer.succeed(Store, connection.storage), methods: methods(cartridge), hostPolicy,
      scope: scope ? readScope(scope) : undefined, readOnly
    }, {
      host: process.env.MW_MCP_HOST ?? "127.0.0.1", port: Number(process.env.MW_MCP_PORT ?? 7481),
      peer: process.env.MW_MCP_PEER, socket: process.env.MW_MCP_SOCKET, token
    })
    process.stderr.write(JSON.stringify({ status: "ready", endpoint: http.endpoint, project, readOnly }) + "\n")
    await new Promise<void>(resolve => {
      const stop = () => {
        process.off("SIGTERM", stop)
        process.off("SIGINT", stop)
        resolve()
      }
      process.once("SIGTERM", stop)
      process.once("SIGINT", stop)
    })
  } finally {
    try { await http?.close() } finally {
      try { await connection.close() } finally { await host.shutdown() }
    }
  }
}
