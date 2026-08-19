import { createServer, type Server as HttpServer } from "node:http";
import type { Server as NetServer } from "node:net";
import { createApp } from "./app";
import { attachEventWebSocket } from "./websocket/events";
import { resetOperations } from "./state/operations";
import { closeActiveTcpSockets, createTcpServer, parseTcpPort } from "./tcp/server";

const HTTP_PORT = Number(process.env.PORT || 3000);
const TCP_PORT = parseTcpPort(process.env.TCP_PORT);

const app = createApp();
const httpServer = createServer(app);
const webSocketServer = attachEventWebSocket(httpServer);
const tcpServer = createTcpServer();

httpServer.listen(HTTP_PORT, "127.0.0.1", () => {
  console.log(`[Mock WyreStorm] HTTP listening at http://localhost:${HTTP_PORT}`);
  console.log(`[Mock WyreStorm] WebSocket events at ws://localhost:${HTTP_PORT}/ws/events`);
});

tcpServer.listen(TCP_PORT, "127.0.0.1", () => {
  console.log(`[Mock WyreStorm] TCP listening at localhost:${TCP_PORT}`);
});

function closeServer(server: HttpServer | NetServer): Promise<void> {
  return new Promise((resolve) => {
    if (!server.listening) {
      resolve();
      return;
    }
    server.close(() => resolve());
  });
}

let shuttingDown = false;
async function shutdown(): Promise<void> {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  resetOperations();
  for (const client of webSocketServer.clients) {
    client.terminate();
  }
  webSocketServer.close();
  closeActiveTcpSockets();
  await Promise.all([closeServer(tcpServer), closeServer(httpServer)]);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown().then(() => process.exit(0));
  });
}

