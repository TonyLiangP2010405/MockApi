import assert from "node:assert/strict";
import { test } from "node:test";
import WebSocket from "ws";
import type { MockEvent } from "../src/models/types";
import { toWebSocketPayload } from "../src/websocket/events";
import { createTestServer, requestJson } from "./helpers";

function waitForMessage(socket: WebSocket, timeoutMs = 1000): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timed out waiting for WebSocket message after ${timeoutMs} ms`));
    }, timeoutMs);

    socket.once("message", (data) => {
      clearTimeout(timeout);
      resolve(JSON.parse(data.toString()) as Record<string, unknown>);
    });
    socket.once("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

test("WebSocket broadcasts device power changes", async () => {
  const server = await createTestServer();
  const socket = new WebSocket(server.wsUrl);

  try {
    await new Promise<void>((resolve, reject) => {
      socket.once("open", resolve);
      socket.once("error", reject);
    });
    const messagePromise = waitForMessage(socket);
    await requestJson(server.url, "/api/device/power", {
      method: "POST",
      body: JSON.stringify({ power: false }),
    });

    const payload = await messagePromise;
    assert.equal(payload.type, "DEVICE_STATE_CHANGED");
    assert.equal(payload.deviceId, "display-01");
    assert.equal(payload.property, "power");
  } finally {
    if (socket.readyState === WebSocket.OPEN) {
      socket.close();
    } else {
      socket.terminate();
    }
    await server.close();
  }
});

function makeEvent(event: Partial<MockEvent> & { type: MockEvent["type"] }): MockEvent {
  return { id: "event-1", timestamp: 123, ...event };
}

test("WebSocket payload mapping preserves event metadata", () => {
  const state = toWebSocketPayload(makeEvent({
    type: "POWER_CHANGED",
    deviceId: "display-01",
    property: "power",
    oldValue: true,
    newValue: false,
  }));
  assert.deepEqual(state, {
    id: "event-1",
    timestamp: 123,
    type: "DEVICE_STATE_CHANGED",
    deviceId: "display-01",
    property: "power",
    oldValue: true,
    newValue: false,
  });

  const online = toWebSocketPayload(makeEvent({ type: "DEVICE_ONLINE", deviceId: "display-01" }));
  assert.equal(online?.type, "DEVICE_ONLINE");
  assert.equal(online?.deviceId, "display-01");

  const offline = toWebSocketPayload(makeEvent({ type: "DEVICE_OFFLINE", deviceId: "display-02" }));
  assert.equal(offline?.type, "DEVICE_OFFLINE");
  assert.equal(offline?.deviceId, "display-02");

  const route = toWebSocketPayload(makeEvent({
    type: "ROUTE_CHANGED",
    oldValue: { input: "HDMI1", output: "DISPLAY1" },
    newValue: { input: "HDMI2", output: "DISPLAY1" },
  }));
  assert.equal(route?.type, "ROUTE_CHANGED");
  assert.equal(route?.input, "HDMI2");
  assert.equal(route?.output, "DISPLAY1");

  const warning = toWebSocketPayload(makeEvent({
    type: "DEVICE_STATE_CHANGED",
    deviceId: "display-02",
    property: "temperature",
    oldValue: 70,
    newValue: 78,
  }));
  assert.equal(warning?.type, "TEMPERATURE_WARNING");
  assert.equal(warning?.temperature, 78);

  const completed = toWebSocketPayload(makeEvent({
    type: "REBOOT_COMPLETED",
    operationId: "op-1",
    deviceId: "display-01",
    status: "completed",
  }));
  assert.equal(completed?.type, "OPERATION_COMPLETED");
  assert.equal(completed?.operationId, "op-1");
  assert.equal(completed?.status, "completed");

  const failed = toWebSocketPayload(makeEvent({
    type: "REBOOT_FAILED",
    operationId: "op-2",
    deviceId: "display-02",
    status: "failed",
    message: "Device is offline",
  }));
  assert.equal(failed?.type, "OPERATION_COMPLETED");
  assert.equal(failed?.status, "failed");
  assert.equal(failed?.message, "Device is offline");

  const simulatedError = toWebSocketPayload(makeEvent({
    type: "SIMULATED_ERROR",
    code: "SIMULATED_503",
    message: "Simulated failure with status 503",
  }));
  assert.equal(simulatedError?.type, "SIMULATED_ERROR");
  assert.equal(simulatedError?.code, "SIMULATED_503");
});

test("maps high-temperature telemetry state changes to warning payloads", () => {
  const payload = toWebSocketPayload(makeEvent({
    type: "DEVICE_STATE_CHANGED",
    deviceId: "display-02",
    property: "temperature",
    oldValue: 78,
    newValue: 76,
  }));

  assert.equal(payload?.type, "TEMPERATURE_WARNING");
  assert.equal(payload?.deviceId, "display-02");
  assert.equal(payload?.property, "temperature");
  assert.equal(payload?.temperature, 76);
});
