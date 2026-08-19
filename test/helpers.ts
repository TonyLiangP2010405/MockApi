import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";
import type { WebSocketServer } from "ws";
import { createApp } from "../src/app";
import { resetEnvironment } from "../src/state/devices";
import { attachEventWebSocket } from "../src/websocket/events";

export interface TestServer {
  app: Express;
  server: Server;
  webSocketServer: WebSocketServer;
  url: string;
  wsUrl: string;
  close: () => Promise<void>;
}

export async function createTestServer(): Promise<TestServer> {
  resetEnvironment();
  const app = createApp();
  const server = createServer(app);
  const webSocketServer = attachEventWebSocket(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    app,
    server,
    webSocketServer,
    url: `http://127.0.0.1:${address.port}`,
    wsUrl: `ws://127.0.0.1:${address.port}/ws/events`,
    close: async () => {
      for (const client of webSocketServer.clients) {
        client.terminate();
      }
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    },
  };
}

export async function requestJson(
  baseUrl: string,
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; headers: Headers; body: any }> {
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  const text = await response.text();
  return {
    status: response.status,
    headers: response.headers,
    body: text ? JSON.parse(text) : undefined,
  };
}
