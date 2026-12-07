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
 * socket. Every other host port stays unreachable. The launcher brings the
 * namespace's loopback up first and lets the session start only after this
 * relay prints "ready", so the session's first connection finds it.
 *
 * Arguments: <port>=<absolute socket path> ...
 */

import { connect, createServer } from "node:net";

const MAX_CONNECTIONS = 64;
const IDLE_TIMEOUT_MS = 10 * 60_000;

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
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen({ host: "127.0.0.1", port }, resolve);
  });
}

// The launcher holds our stdin; its exit, however abrupt, ends us.
process.stdin.on("end", () => process.exit(0));
process.stdin.on("error", () => process.exit(0));
process.stdin.resume();
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));

Promise.all(routes.map(listen)).then(
  () => process.stdout.write("ready\n"),
  (error) => {
    console.error(`[session-sandbox-host-ports] ${error.message}`);
    process.exit(1);
  },
);
