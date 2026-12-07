#!/usr/bin/env node

/**
 * The only way out of a firewalled session sandbox to host loopback.
 *
 * A limited-user view may name host loopback ports (`ports`, e.g. a local
 * model gateway). The network launcher listens for each on a Unix socket in
 * the host temp directory that every sandbox replaces with its own private
 * /tmp, and splices it to 127.0.0.1:<port> on the host. It starts this relay
 * inside the sandbox's user and network namespaces, outside Bubblewrap, so
 * the agent can neither see nor signal it: the relay listens on
 * 127.0.0.1:<port> inside the namespace and forwards each connection to that
 * socket. Every other host port stays unreachable.
 *
 * Arguments: <port>=<absolute socket path> ...
 */

import { connect, createServer } from "node:net";

const MAX_CONNECTIONS = 64;
const IDLE_TIMEOUT_MS = 10 * 60_000;
/** Loopback comes up only after the launcher lets the namespace go on. */
const LISTEN_RETRY_MS = 50;
const LISTEN_DEADLINE_MS = 10_000;

const routes = process.argv.slice(2).map((entry) => {
  const match = /^([0-9]{1,5})=(\/.+)$/.exec(entry);
  const port = match ? Number(match[1]) : 0;
  if (!match || port < 1 || port > 65535) {
    console.error("[session-sandbox-host-ports] usage: <port>=<socket> ...");
    process.exit(2);
  }
  return { port, socketPath: match[2] };
});

/** Splice two sockets; a clean close ends the other side after it flushes. */
function splice(client, upstream) {
  for (const socket of [client, upstream]) {
    socket.on("error", () => {
      client.destroy();
      upstream.destroy();
    });
    socket.setTimeout(IDLE_TIMEOUT_MS, () => {
      client.destroy();
      upstream.destroy();
    });
  }
  client.pipe(upstream);
  upstream.pipe(client);
  client.once("close", (hadError) =>
    hadError ? upstream.destroy() : upstream.end(),
  );
  upstream.once("close", (hadError) =>
    hadError ? client.destroy() : client.end(),
  );
}

function listen({ port, socketPath }) {
  const server = createServer({ allowHalfOpen: false }, (client) =>
    splice(client, connect(socketPath)),
  );
  server.maxConnections = MAX_CONNECTIONS;
  const deadline = Date.now() + LISTEN_DEADLINE_MS;
  const attempt = () => server.listen({ host: "127.0.0.1", port });
  server.on("error", (error) => {
    if (error?.code === "EADDRNOTAVAIL" && Date.now() < deadline) {
      setTimeout(attempt, LISTEN_RETRY_MS);
      return;
    }
    console.error(`[session-sandbox-host-ports] ${port}: ${error.message}`);
  });
  attempt();
}

// The launcher holds our stdin; its exit, however abrupt, ends us.
process.stdin.on("end", () => process.exit(0));
process.stdin.on("error", () => process.exit(0));
process.stdin.resume();
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

for (const route of routes) listen(route);
