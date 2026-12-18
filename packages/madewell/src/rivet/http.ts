import { timingSafeEqual } from "node:crypto"
import { createServer } from "node:http"
import { chmodSync, lstatSync } from "node:fs"
import { dirname, isAbsolute } from "node:path"
import { isIPv4 } from "node:net"
import { createMcpHandler } from "@modelcontextprotocol/server"
import { toNodeHandler } from "@modelcontextprotocol/node"
import { trustedHosts } from "../consent.ts"
import { serverFactory, type ServerOptions } from "../mcp.ts"
import { invalid } from "../store.ts"

export type Listener = { host: string, port: number, token: string, peer?: string, socket?: string }
const local = (ip: string) => isIPv4(ip) && /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(ip)

/** Machine-to-machine only. Bind to one private interface, never a wildcard. */
export async function listen(options: ServerOptions, listener: Listener) {
  const { host, port, token, peer, socket } = listener
  if (socket !== undefined) {
    // A private relay can share this directory without access to any keys.
    if (peer || !port || !isAbsolute(socket) || !/^[a-z0-9][a-z0-9-]{0,62}$/.test(host)) {
      invalid("Supply an absolute socket path and the private gateway service name. Check the peer at the relay.")
    }
    const parent = lstatSync(dirname(socket))
    if (!parent.isDirectory() || (parent.mode & 0o077) !== 0 || parent.uid !== process.getuid?.() ||
        lstatSync(socket, { throwIfNoEntry: false })) invalid("Use an unused socket inside a private service directory.")
  } else if (!local(host) || (!host.startsWith("127.") && !peer) || (peer !== undefined && !local(peer))) {
    invalid("Use loopback or a private IPv4 address with a specific gateway peer.")
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) invalid("Choose a valid listener port.")
  if (!/^[A-Za-z0-9_-]{32,256}$/.test(token)) invalid("A private base64url gateway key is required.")
  const expected = Buffer.from("Bearer " + token)
  const maxRequestBodySize = 4 * 1024 * 1024
  const mcp = createMcpHandler(await serverFactory({
    ...options, hostPolicy: options.hostPolicy ?? trustedHosts("", [])
  }), { maxSubscriptions: 0, maxRequestBodySize })
  const handle = toNodeHandler(mcp, { maxRequestBodySize })
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 10_000 }, (req, res) => {
    res.setHeader("cache-control", "no-store")
    const deny = (status: number) => { res.writeHead(status, { connection: "close" }).end() }
    const address = server.address()
    if (!address || req.headers.host !== host + ":" + (typeof address === "string" ? port : address.port) ||
        req.headers.origin !== undefined || (peer && req.socket.remoteAddress !== peer)) return deny(403)
    if (req.url !== "/mcp") return deny(404)
    const authorization = Buffer.from(req.headers.authorization ?? "")
    if (authorization.length !== expected.length || !timingSafeEqual(authorization, expected)) {
      res.setHeader("www-authenticate", 'Bearer realm="madewell"')
      return deny(401)
    }
    if (req.method !== "POST") {
      res.setHeader("allow", "POST")
      return deny(405)
    }
    const size = Number(req.headers["content-length"])
    if (size > maxRequestBodySize) return deny(413)
    // The transport never needs the bearer value once the request is authenticated.
    delete req.headers.authorization
    void handle(req, res).catch(() => { if (res.headersSent) res.destroy(); else deny(500) })
  })
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      const ready = () => { server.off("error", reject); resolve() }
      if (socket) server.listen(socket, ready)
      else server.listen(port, host, ready)
    })
    if (socket) chmodSync(socket, 0o600)
  } catch (cause) {
    if (server.listening) server.close()
    await mcp.close()
    throw cause
  }
  const address = server.address()
  if (!address) throw new Error("No MCP listener")
  return {
    endpoint: "http://" + host + ":" + (typeof address === "string" ? port : address.port) + "/mcp",
    async close() {
      const stopped = new Promise<void>(resolve => server.close(() => resolve()))
      await mcp.close()
      await stopped
    }
  }
}
