import net from "node:net";
import { executeCommand } from "../services/commandService";

export const DEFAULT_TCP_PORT = 9000;

const activeTcpSockets = new Set<net.Socket>();

export function closeActiveTcpSockets(): void {
  for (const socket of activeTcpSockets) {
    socket.destroy();
  }
}

export function parseTcpPort(value: string | undefined): number {
  if (value === undefined) {
    return DEFAULT_TCP_PORT;
  }
  if (!/^\d+$/.test(value)) {
    throw new Error("TCP_PORT must be an integer between 0 and 65535");
  }

  const port = Number(value);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error("TCP_PORT must be an integer between 0 and 65535");
  }
  return port;
}

export function createTcpServer(): net.Server {
  return net.createServer((socket) => {
    activeTcpSockets.add(socket);
    socket.once("close", () => activeTcpSockets.delete(socket));
    console.log("[TCP] Client connected");

    let buffer = "";
    let pending = Promise.resolve();

    socket.on("data", (chunk: Buffer) => {
      buffer += chunk.toString("utf8");
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        console.log(`[TCP] Received: ${line}`);
        pending = pending.then(async () => {
          const result = await executeCommand(line);
          if (socket.destroyed) {
            return;
          }
          socket.write(`${result.text}\n`);
          console.log(`[TCP] Sent: ${result.text}`);
        });
      }
    });

    socket.on("error", (error) => {
      console.error(`[TCP] Client error: ${error.message}`);
    });
  });
}
