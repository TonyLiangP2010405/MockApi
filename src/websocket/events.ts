import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Socket } from "node:net";
import WebSocket, { WebSocketServer } from "ws";
import type { MockEvent } from "../models/types";
import { onMockEvent } from "../services/eventBus";

const EVENT_PATH = "/ws/events";
const HIGH_TEMPERATURE_THRESHOLD = 70;
const DEVICE_PROPERTY_EVENTS = new Set([
  "POWER_CHANGED",
  "INPUT_CHANGED",
  "VOLUME_CHANGED",
  "MUTE_CHANGED",
  "DEVICE_STATE_CHANGED",
]);

export type WebSocketEventType =
  | "DEVICE_STATE_CHANGED"
  | "DEVICE_ONLINE"
  | "DEVICE_OFFLINE"
  | "ROUTE_CHANGED"
  | "TEMPERATURE_WARNING"
  | "OPERATION_COMPLETED"
  | "SIMULATED_ERROR";

export type WebSocketPayload = Record<string, unknown> & {
  type: WebSocketEventType;
  timestamp: number;
};

function isRoute(value: unknown): value is { input: string; output: string } {
  if (!value || typeof value !== "object") {
    return false;
  }
  const route = value as Record<string, unknown>;
  return typeof route.input === "string" && typeof route.output === "string";
}

export function toWebSocketPayload(event: MockEvent): WebSocketPayload | undefined {
  if (
    event.property === "temperature"
    && typeof event.newValue === "number"
    && event.newValue > HIGH_TEMPERATURE_THRESHOLD
  ) {
    return {
      ...event,
      type: "TEMPERATURE_WARNING",
      temperature: event.newValue,
    };
  }

  if (DEVICE_PROPERTY_EVENTS.has(event.type)) {
    return { ...event, type: "DEVICE_STATE_CHANGED" };
  }

  if (event.type === "DEVICE_ONLINE" || event.type === "DEVICE_OFFLINE") {
    return { ...event, type: event.type };
  }

  if (event.type === "ROUTE_CHANGED") {
    if (!isRoute(event.newValue)) {
      return undefined;
    }
    return {
      ...event,
      type: "ROUTE_CHANGED",
      input: event.newValue.input,
      output: event.newValue.output,
    };
  }

  if (event.type === "REBOOT_COMPLETED" || event.type === "REBOOT_FAILED") {
    return { ...event, type: "OPERATION_COMPLETED" };
  }

  if (event.type === "SIMULATED_ERROR") {
    return { ...event, type: "SIMULATED_ERROR" };
  }

  return undefined;
}

function isEventPath(request: IncomingMessage): boolean {
  if (!request.url) {
    return false;
  }
  try {
    const host = request.headers.host ?? "127.0.0.1";
    return new URL(request.url, `http://${host}`).pathname === EVENT_PATH;
  } catch {
    return false;
  }
}

export function attachEventWebSocket(server: HttpServer): WebSocketServer {
  const webSocketServer = new WebSocketServer({ noServer: true });

  server.on("upgrade", (request, socket: Socket, head) => {
    if (!isEventPath(request)) {
      socket.destroy();
      return;
    }

    webSocketServer.handleUpgrade(request, socket, head, (client) => {
      webSocketServer.emit("connection", client, request);
    });
  });

  webSocketServer.on("connection", (socket) => {
    console.log("[WebSocket] Client connected");
    const unsubscribe = onMockEvent((event) => {
      const payload = toWebSocketPayload(event);
      if (payload && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify(payload));
      }
    });

    socket.on("close", unsubscribe);
  });

  return webSocketServer;
}
