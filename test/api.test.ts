import { after, before, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { createConnection, type AddressInfo } from "node:net";
import { getValue } from "../src/db";
import { getEvents } from "../src/state/events";
import { resetEnvironment } from "../src/state/devices";
import { getSimulation } from "../src/state/simulation";
import { selectLatencyDelay } from "../src/middleware/simulation";
import { executeCommand } from "../src/services/commandService";
import { closeActiveTcpSockets, createTcpServer, parseTcpPort } from "../src/tcp/server";
import { createTestServer, requestJson } from "./helpers";

let server: Awaited<ReturnType<typeof createTestServer>>;

before(async () => {
  server = await createTestServer();
});

after(async () => {
  await server.close();
});

describe("foundation", () => {
  it("serves the developer control panel", async () => {
    const response = await fetch(`${server.url}/`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type")?.includes("text/html"), true);
    assert.match(await response.text(), /Mock WyreStorm/);
  });

  it("returns the health contract", async () => {
    const response = await requestJson(server.url, "/health");
    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      status: "ok",
      service: "mock-wyrestorm",
      uptime: response.body.uptime,
    });
    assert.equal(typeof response.body.uptime, "number");
  });

  it("keeps the legacy device status endpoint", async () => {
    const response = await requestJson(server.url, "/api/device/status");
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.device.input, "HDMI1");
    assert.equal(response.body.device.volume, 40);
  });

  it("changes power through the legacy endpoint", async () => {
    const response = await requestJson(server.url, "/api/device/power", {
      method: "POST",
      body: JSON.stringify({ power: false }),
    });
    assert.deepEqual(response.body, { success: true, power: false });
  });

  it("rejects invalid volume values", async () => {
    const response = await requestJson(server.url, "/api/device/volume", {
      method: "POST",
      body: JSON.stringify({ volume: 101 }),
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, "INVALID_VOLUME");
  });

  it("rejects invalid HDMI inputs", async () => {
    const response = await requestJson(server.url, "/api/device/input", {
      method: "POST",
      body: JSON.stringify({ input: "HDMI9" }),
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_INPUT");
  });

  it("returns all devices and supports a dynamic device URL", async () => {
    const collection = await requestJson(server.url, "/api/devices");
    assert.equal(collection.status, 200);
    assert.equal(Array.isArray(collection.body), true);
    assert.equal(collection.body.length, 3);

    const device = await requestJson(server.url, "/api/devices/display-02");
    assert.equal(device.status, 200);
    assert.equal(device.body.id, "display-02");
  });

  it("allows known-state queries while rejecting offline controls", async () => {
    const offline = await requestJson(server.url, "/api/devices/display-02/online", {
      method: "POST",
      body: JSON.stringify({ online: false }),
    });
    assert.equal(offline.status, 200);

    const query = await requestJson(server.url, "/api/devices/display-02");
    assert.equal(query.status, 200);
    assert.equal(query.body.online, false);

    const control = await requestJson(server.url, "/api/devices/display-02/power", {
      method: "POST",
      body: JSON.stringify({ power: true }),
    });
    assert.equal(control.status, 503);
    assert.equal(control.body.error.code, "DEVICE_UNAVAILABLE");
  });

  it("patches supported state and emits one event per changed property", async () => {
    const before = getEvents().length;
    const response = await requestJson(server.url, "/api/devices/display-01", {
      method: "PATCH",
      body: JSON.stringify({ muted: true, temperature: 43, signal: 94 }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.muted, true);
    assert.equal(response.body.temperature, 43);
    assert.equal(response.body.signal, 94);
    const events = getEvents().slice(before);
    assert.deepEqual(
      events.map((event) => ({ type: event.type, property: event.property, oldValue: event.oldValue, newValue: event.newValue })),
      [
        { type: "DEVICE_STATE_CHANGED", property: "muted", oldValue: false, newValue: true },
        { type: "DEVICE_STATE_CHANGED", property: "temperature", oldValue: 42, newValue: 43 },
        { type: "DEVICE_STATE_CHANGED", property: "signal", oldValue: 95, newValue: 94 },
      ],
    );
  });

  it("continues bulk control after failures and returns per-device results", async () => {
    const response = await requestJson(server.url, "/api/devices/bulk", {
      method: "POST",
      body: JSON.stringify({
        deviceIds: ["display-01", "matrix-01", "display-02"],
        command: { power: true },
      }),
    });

    assert.equal(response.status, 200);
    assert.equal(response.body.success, false);
    assert.deepEqual(response.body.results, [
      { deviceId: "display-01", success: true },
      {
        deviceId: "matrix-01",
        success: false,
        error: { code: "DEVICE_NOT_CONTROLLABLE", message: "Device is not controllable" },
      },
      {
        deviceId: "display-02",
        success: false,
        error: { code: "DEVICE_UNAVAILABLE", message: "Device unavailable" },
      },
    ]);

    const display = await requestJson(server.url, "/api/devices/display-01");
    assert.equal(display.body.power, true);
  });

  it("persists the complete device collection after a non-legacy mutation", async () => {
    resetEnvironment();
    const response = await requestJson(server.url, "/api/devices/display-02/online", {
      method: "POST",
      body: JSON.stringify({ online: false }),
    });
    assert.equal(response.status, 200);

    const raw = getValue("devices");
    assert.ok(raw);
    const persisted = JSON.parse(raw);
    assert.deepEqual(
      persisted.map((device: { id: string; online: boolean }) => ({ id: device.id, online: device.online })),
      [
        { id: "display-01", online: true },
        { id: "display-02", online: false },
        { id: "matrix-01", online: true },
      ],
    );
  });
});

describe("raw command protocols", () => {
  beforeEach(() => {
    resetEnvironment();
  });

  it("accepts raw text commands", async () => {
    const response = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "VOLUME display-01 60\n",
    });
    assert.equal(response.status, 200);
    assert.match(await response.text(), /OK VOLUME display-01 60/);

    const status = await requestJson(server.url, "/api/device/status");
    assert.equal(status.body.device.volume, 60);
  });

  it("returns an error for an unknown raw command", async () => {
    const response = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "BOGUS display-01\n",
    });
    assert.equal(response.status, 400);
    assert.match(await response.text(), /ERR INVALID_COMMAND/);
  });

  it("requires a text/plain raw command body", async () => {
    const response = await fetch(`${server.url}/api/command`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify("VOLUME display-01 60"),
    });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get("content-type")?.includes("text/plain"), true);
    assert.match(await response.text(), /ERR INVALID_COMMAND/);
  });

  it("executes the exact POWER, INPUT, ROUTE, and STATUS contracts", async () => {
    const power = await executeCommand("POWER display-01 OFF");
    assert.deepEqual({ ok: power.ok, text: power.text }, { ok: true, text: "OK POWER display-01 OFF" });

    const input = await executeCommand("INPUT display-01 HDMI2");
    assert.deepEqual({ ok: input.ok, text: input.text }, { ok: true, text: "OK INPUT display-01 HDMI2" });

    const route = await executeCommand("ROUTE HDMI3 DISPLAY2");
    assert.deepEqual({ ok: route.ok, text: route.text }, { ok: true, text: "OK ROUTE HDMI3 DISPLAY2" });

    const status = await executeCommand("STATUS display-01");
    assert.equal(status.ok, true);
    assert.match(status.text, /^OK STATUS display-01 \{\"id\":\"display-01\"/);
    assert.equal((status.data as { input: string }).input, "HDMI2");
  });

  it("returns stable errors for invalid command arity and values", async () => {
    const cases: Array<[string, string]> = [
      ["POWER display-01", "ERR INVALID_COMMAND"],
      ["POWER display-01 MAYBE", "ERR INVALID_POWER"],
      ["INPUT display-01", "ERR INVALID_COMMAND"],
      ["INPUT display-01 HDMI9", "ERR INVALID_INPUT"],
      ["VOLUME display-01", "ERR INVALID_COMMAND"],
      ["VOLUME display-01 101", "ERR INVALID_VOLUME"],
      ["ROUTE HDMI9 DISPLAY1", "ERR INVALID_ROUTE"],
      ["STATUS display-01 extra", "ERR INVALID_COMMAND"],
      ["STATUS missing-device", "ERR DEVICE_NOT_FOUND"],
    ];

    for (const [command, expected] of cases) {
      const result = await executeCommand(command);
      assert.equal(result.ok, false, command);
      assert.equal(result.text, expected, command);
    }
  });

  it("validates TCP_PORT values before startup", () => {
    assert.equal(parseTcpPort(undefined), 9000);
    assert.equal(parseTcpPort("0"), 0);

    for (const value of ["", "abc", "1.5", "-1", "65536", "999999999999999999999999"]) {
      assert.throws(
        () => parseTcpPort(value),
        /TCP_PORT must be an integer between 0 and 65535/,
        value,
      );
    }
  });

  it("shares command state with TCP clients and buffers partial chunks", async () => {
    const tcpServer = createTcpServer();
    await new Promise<void>((resolve, reject) => {
      tcpServer.once("error", reject);
      tcpServer.listen(0, "127.0.0.1", resolve);
    });
    const port = (tcpServer.address() as AddressInfo).port;

    try {
      const response = await new Promise<string>((resolve, reject) => {
        const socket = createConnection({ host: "127.0.0.1", port });
        let received = "";
        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => {
          received += chunk;
          if (received.includes("\n")) {
            socket.end();
            resolve(received);
          }
        });
        socket.on("error", reject);
        socket.on("connect", () => {
          socket.write("VOLUME display-01 ");
          setTimeout(() => socket.write("60\n"), 5);
        });
      });

      assert.equal(response, "OK VOLUME display-01 60\n");
      const status = await requestJson(server.url, "/api/device/status");
      assert.equal(status.body.device.volume, 60);
    } finally {
      await new Promise<void>((resolve, reject) => {
        tcpServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });

  it("preserves response ordering for multiple newline-delimited TCP commands", async () => {
    const tcpServer = createTcpServer();
    await new Promise<void>((resolve, reject) => {
      tcpServer.once("error", reject);
      tcpServer.listen(0, "127.0.0.1", resolve);
    });
    const port = (tcpServer.address() as AddressInfo).port;

    try {
      const responses = await new Promise<string[]>((resolve, reject) => {
        const socket = createConnection({ host: "127.0.0.1", port });
        let received = "";
        socket.setEncoding("utf8");
        socket.on("data", (chunk: string) => {
          received += chunk;
          const lines = received.split("\n");
          if (lines.length >= 4) {
            socket.end();
            resolve(lines.slice(0, 3));
          }
        });
        socket.on("error", reject);
        socket.on("connect", () => {
          socket.write(
            "POWER display-01 OFF\nINPUT display-01 HDMI2\nSTATUS display-01\n",
          );
        });
      });

      assert.deepEqual(responses.slice(0, 2), [
        "OK POWER display-01 OFF",
        "OK INPUT display-01 HDMI2",
      ]);
      assert.match(responses[2], /^OK STATUS display-01 \{"id":"display-01"/);
    } finally {
      await new Promise<void>((resolve, reject) => {
        tcpServer.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});

describe("event, alert, and operation APIs", () => {
  beforeEach(() => {
    resetEnvironment();
  });

  it("records filtered paginated events", async () => {
    await requestJson(server.url, "/api/device/power", {
      method: "POST",
      body: JSON.stringify({ power: false }),
    });
    const response = await requestJson(server.url, "/api/events?type=POWER_CHANGED&page=1&limit=1");
    assert.equal(response.status, 200);
    assert.equal(response.body.pagination.page, 1);
    assert.equal(response.body.pagination.limit, 1);
    assert.equal(response.body.pagination.total >= 1, true);
    assert.equal(response.body.data[0].type, "POWER_CHANGED");
  });

  it("creates and acknowledges a high-temperature alert", async () => {
    await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 78 }),
    });
    const alerts = await requestJson(server.url, "/api/alerts");
    const alert = alerts.body.find((item: any) => item.type === "HIGH_TEMPERATURE");
    assert.equal(alert.acknowledged, false);

    const acknowledged = await requestJson(server.url, `/api/alerts/${alert.id}/acknowledge`, {
      method: "POST",
    });
    assert.equal(acknowledged.status, 200);
    assert.equal(acknowledged.body.acknowledged, true);
  });

  it("moves reboot from pending to completed", async () => {
    const started = await requestJson(server.url, "/api/devices/display-01/reboot", {
      method: "POST",
    });
    assert.equal(started.status, 202);
    assert.equal(started.body.status, "pending");

    const pending = await requestJson(server.url, `/api/operations/${started.body.operationId}`);
    assert.equal(pending.body.status, "pending");

    await new Promise((resolve) => setTimeout(resolve, 850));
    const completed = await requestJson(server.url, `/api/operations/${started.body.operationId}`);
    assert.equal(completed.body.status, "completed");
  });

  it("filters event history by deviceId", async () => {
    await requestJson(server.url, "/api/devices/display-01", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 43 }),
    });
    await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 39 }),
    });

    const response = await requestJson(server.url, "/api/events?type=DEVICE_STATE_CHANGED&deviceId=display-02");
    assert.equal(response.status, 200);
    assert.equal(response.body.pagination.total, 1);
    assert.equal(response.body.data[0].deviceId, "display-02");
  });

  it("deletes all events and reports the deleted count", async () => {
    await requestJson(server.url, "/api/device/power", {
      method: "POST",
      body: JSON.stringify({ power: false }),
    });

    const deleted = await requestJson(server.url, "/api/events", { method: "DELETE" });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.success, true);
    assert.equal(deleted.body.deleted, 1);

    const remaining = await requestJson(server.url, "/api/events");
    assert.deepEqual(remaining.body.data, []);
    assert.equal(remaining.body.pagination.total, 0);
    assert.equal(remaining.body.pagination.pages, 0);
  });

  it("rejects invalid event pagination values", async () => {
    const zeroPage = await requestJson(server.url, "/api/events?page=0");
    assert.equal(zeroPage.status, 400);
    assert.equal(zeroPage.body.error.code, "INVALID_PAGINATION");

    const invalidLimit = await requestJson(server.url, "/api/events?limit=not-a-number");
    assert.equal(invalidLimit.status, 400);
    assert.equal(invalidLimit.body.error.code, "INVALID_PAGINATION");
  });

  it("caps the event page limit at 100", async () => {
    const response = await requestJson(server.url, "/api/events?limit=101");
    assert.equal(response.status, 200);
    assert.equal(response.body.pagination.limit, 100);
  });

  it("creates a low-signal alert", async () => {
    await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ signal: 29 }),
    });

    const alerts = await requestJson(server.url, "/api/alerts");
    const alert = alerts.body.find((item: any) => item.type === "LOW_SIGNAL");
    assert.equal(alert.deviceId, "display-02");
    assert.equal(alert.message, "Display signal is below threshold");
    assert.equal(alert.acknowledged, false);
  });

  it("creates an offline-device alert", async () => {
    await requestJson(server.url, "/api/devices/display-02/online", {
      method: "POST",
      body: JSON.stringify({ online: false }),
    });

    const alerts = await requestJson(server.url, "/api/alerts");
    const alert = alerts.body.find((item: any) => item.type === "DEVICE_OFFLINE");
    assert.equal(alert.deviceId, "display-02");
    assert.equal(alert.message, "Device is offline");
  });

  it("does not duplicate an active alert", async () => {
    await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 78 }),
    });
    await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 79 }),
    });

    const alerts = await requestJson(server.url, "/api/alerts");
    assert.equal(
      alerts.body.filter((item: any) => item.type === "HIGH_TEMPERATURE" && item.deviceId === "display-02").length,
      1,
    );
  });

  it("evaluates high-temperature alerts for matrix devices", async () => {
    await requestJson(server.url, "/api/devices/matrix-01", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 78 }),
    });

    const alerts = await requestJson(server.url, "/api/alerts");
    const alert = alerts.body.find((item: any) => item.type === "HIGH_TEMPERATURE");
    assert.equal(alert.deviceId, "matrix-01");
    assert.equal(alert.message, "Display temperature is above threshold");
  });

  it("fails a reboot when the device is offline", async () => {
    await requestJson(server.url, "/api/devices/display-02/online", {
      method: "POST",
      body: JSON.stringify({ online: false }),
    });
    const started = await requestJson(server.url, "/api/devices/display-02/reboot", { method: "POST" });
    assert.equal(started.status, 202);

    await new Promise((resolve) => setTimeout(resolve, 850));
    const failed = await requestJson(server.url, `/api/operations/${started.body.operationId}`);
    assert.equal(failed.body.status, "failed");
    assert.equal(failed.body.message, "Device is offline");
  });

  it("clears pending reboot timers during environment reset", async () => {
    const started = await requestJson(server.url, "/api/devices/display-01/reboot", { method: "POST" });
    resetEnvironment();

    await new Promise((resolve) => setTimeout(resolve, 850));
    const operation = await requestJson(server.url, `/api/operations/${started.body.operationId}`);
    assert.equal(operation.status, 404);
    assert.equal(operation.body.error.code, "OPERATION_NOT_FOUND");

    const events = await requestJson(server.url, "/api/events");
    assert.equal(events.body.pagination.total, 0);
  });
});

describe("matrix, telemetry, and data APIs", () => {
  beforeEach(() => {
    resetEnvironment();
  });

  it("sets a valid matrix route and publishes a route event", async () => {
    const before = getEvents().length;
    const response = await requestJson(server.url, "/api/matrix/route", {
      method: "POST",
      body: JSON.stringify({ input: "HDMI2", output: "DISPLAY1" }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.route, { input: "HDMI2", output: "DISPLAY1" });

    const routes = await requestJson(server.url, "/api/matrix/routes");
    assert.equal(routes.body.some((route: any) => route.input === "HDMI2" && route.output === "DISPLAY1"), true);
    assert.deepEqual(getEvents().slice(before).map(({ type, property, oldValue, newValue }) => ({ type, property, oldValue, newValue })), [
      {
        type: "ROUTE_CHANGED",
        property: "route",
        oldValue: { input: "HDMI1", output: "DISPLAY1" },
        newValue: { input: "HDMI2", output: "DISPLAY1" },
      },
    ]);
  });

  it("rejects invalid matrix names", async () => {
    const response = await requestJson(server.url, "/api/matrix/route", {
      method: "POST",
      body: JSON.stringify({ input: "HDMI9", output: "DISPLAY1" }),
    });
    assert.equal(response.status, 400);
    assert.equal(response.body.error.code, "INVALID_ROUTE");
  });

  it("returns bounded telemetry records and updates shared display metrics", async () => {
    const response = await requestJson(server.url, "/api/telemetry");
    assert.equal(response.status, 200);
    assert.equal(Array.isArray(response.body), true);
    assert.equal(response.body.length, 2);
    for (const record of response.body) {
      assert.equal(typeof record.deviceId, "string");
      assert.equal(record.temperature >= 0 && record.temperature <= 100, true);
      assert.equal(record.signal >= 0 && record.signal <= 100, true);
      assert.equal(typeof record.timestamp, "number");
    }

    const devices = await requestJson(server.url, "/api/devices");
    for (const record of response.body) {
      const device = devices.body.find((candidate: any) => candidate.id === record.deviceId);
      assert.equal(device.temperature, record.temperature);
      assert.equal(device.signal, record.signal);
    }
  });

  it("publishes telemetry state changes once and exposes high temperature events", async () => {
    const baseline = await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 78 }),
    });
    assert.equal(baseline.status, 200);
    const cleared = await requestJson(server.url, "/api/events", { method: "DELETE" });
    assert.equal(cleared.status, 200);

    const originalNow = Date.now;
    Date.now = () => 0;
    try {
      const firstTelemetry = await requestJson(server.url, "/api/telemetry");
      assert.equal(firstTelemetry.status, 200);
      const firstEvents = await requestJson(
        server.url,
        "/api/events?type=DEVICE_STATE_CHANGED&deviceId=display-02&limit=100",
      );
      const firstTemperatureEvents = firstEvents.body.data.filter((event: any) => event.property === "temperature");
      assert.equal(firstTemperatureEvents.length, 1);
      assert.equal(firstTemperatureEvents[0].oldValue, 78);
      assert.equal(firstTemperatureEvents[0].newValue > 70, true);

      const secondTelemetry = await requestJson(server.url, "/api/telemetry");
      assert.equal(secondTelemetry.status, 200);
      const secondEvents = await requestJson(
        server.url,
        "/api/events?type=DEVICE_STATE_CHANGED&deviceId=display-02&limit=100",
      );
      assert.equal(
        secondEvents.body.data.filter((event: any) => event.property === "temperature").length,
        1,
      );
    } finally {
      Date.now = originalNow;
    }
  });

  it("serves equivalent data formats", async () => {
    const json = await requestJson(server.url, "/api/data/json");
    assert.equal(json.headers.get("content-type")?.includes("application/json"), true);
    assert.deepEqual(json.body, [
      { device: "display-01", power: true, volume: 40 },
      { device: "display-02", power: false, volume: 30 },
    ]);

    const csv = await fetch(`${server.url}/api/data/csv`);
    assert.equal(csv.headers.get("content-type")?.includes("text/csv"), true);
    assert.equal(await csv.text(), "device,power,volume\ndisplay-01,true,40\ndisplay-02,false,30\n");

    const xml = await fetch(`${server.url}/api/data/xml`);
    assert.equal(xml.headers.get("content-type")?.includes("application/xml"), true);
    assert.equal(
      await xml.text(),
      "<devices><device><id>display-01</id><power>true</power><volume>40</volume></device><device><id>display-02</id><power>false</power><volume>30</volume></device></devices>",
    );

    const text = await fetch(`${server.url}/api/data/text`);
    assert.equal(text.headers.get("content-type")?.includes("text/plain"), true);
    assert.equal(await text.text(), "display-01: power=true volume=40\ndisplay-02: power=false volume=30\n");
  });
});

describe("simulation APIs", () => {
  beforeEach(() => {
    delete process.env.API_AUTH_ENABLED;
    delete process.env.API_KEY;
    resetEnvironment();
  });

  it("simulates a configured failure and can reset it", async () => {
    const enabled = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    });
    assert.equal(enabled.status, 200);

    const failed = await requestJson(server.url, "/api/devices");
    assert.equal(failed.status, 503);
    assert.equal(failed.body.success, false);
    assert.equal(failed.body.error.code, "SIMULATED_503");

    const resetSimulation = await requestJson(server.url, "/api/simulation/reset", { method: "POST" });
    assert.equal(resetSimulation.status, 200);
    const recovered = await requestJson(server.url, "/api/devices");
    assert.equal(recovered.status, 200);
  });

  it("resets the entire environment", async () => {
    await requestJson(server.url, "/api/device/power", {
      method: "POST",
      body: JSON.stringify({ power: false }),
    });
    await requestJson(server.url, "/api/matrix/route", {
      method: "POST",
      body: JSON.stringify({ input: "HDMI4", output: "DISPLAY1" }),
    });
    const reset = await requestJson(server.url, "/api/reset", { method: "POST" });
    assert.equal(reset.status, 200);

    const status = await requestJson(server.url, "/api/device/status");
    assert.equal(status.body.device.power, true);
    const routes = await requestJson(server.url, "/api/matrix/routes");
    assert.equal(routes.body.some((route: any) => route.input === "HDMI1" && route.output === "DISPLAY1"), true);
  });

  it("applies the overheating scenario without automatic remediation", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/overheating", { method: "POST" });
    assert.equal(response.status, 200);
    const devices = await requestJson(server.url, "/api/devices");
    const hot = devices.body.find((device: any) => device.id === "display-02");
    assert.equal(hot.temperature > 70, true);
    assert.equal(hot.power, false);
  });

  it("rejects invalid latency, status code, and probability settings", async () => {
    const invalidLatency = await requestJson(server.url, "/api/simulation/latency", {
      method: "POST",
      body: JSON.stringify({ min: -1, max: 1 }),
    });
    assert.equal(invalidLatency.status, 400);
    assert.equal(invalidLatency.body.error.code, "INVALID_LATENCY");

    const reversedLatency = await requestJson(server.url, "/api/simulation/latency", {
      method: "POST",
      body: JSON.stringify({ min: 2, max: 1 }),
    });
    assert.equal(reversedLatency.status, 400);
    assert.equal(reversedLatency.body.error.code, "INVALID_LATENCY");

    const invalidStatus = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 418, probability: 1 }),
    });
    assert.equal(invalidStatus.status, 400);
    assert.equal(invalidStatus.body.error.code, "INVALID_STATUS_CODE");

    for (const probability of [-0.1, 1.1]) {
      const invalidProbability = await requestJson(server.url, "/api/simulation/failure", {
        method: "POST",
        body: JSON.stringify({ enabled: true, statusCode: 503, probability }),
      });
      assert.equal(invalidProbability.status, 400);
      assert.equal(invalidProbability.body.error.code, "INVALID_PROBABILITY");
    }
  });

  it("accepts finite fractional latency bounds", async () => {
    const response = await requestJson(server.url, "/api/simulation/latency", {
      method: "POST",
      body: JSON.stringify({ min: 0.5, max: 1.5 }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(response.body.simulation.latency, { enabled: true, min: 0.5, max: 1.5 });
  });

  it("selects latency within configured integer bounds", () => {
    const selections = [-1, 0, 0.25, 0.5, 0.999999, 1, 2]
      .map((randomValue) => selectLatencyDelay(2, 3, randomValue));
    assert.equal(selections[1], 2);
    assert.equal(selections[5], 3);
    for (const selection of selections) {
      assert.equal(selection >= 2 && selection <= 3, true);
    }
  });

  it("keeps the API open and reports malformed JSON when auth is disabled", async () => {
    const malformed = await requestJson(server.url, "/api/simulation/error", {
      method: "POST",
      body: "{",
    });
    assert.equal(malformed.status, 400);
    assert.equal(malformed.body.error.code, "INVALID_JSON");

    const devices = await requestJson(server.url, "/api/devices");
    assert.equal(devices.status, 200);
  });

  it("checks the API key before parsing malformed JSON when auth is enabled", async () => {
    process.env.API_AUTH_ENABLED = "true";
    process.env.API_KEY = "task-4-test-key";
    try {
      const missingKey = await requestJson(server.url, "/api/simulation/error", {
        method: "POST",
        body: "{",
      });
      assert.equal(missingKey.status, 401);
      assert.equal(missingKey.body.error.code, "UNAUTHORIZED");

      const wrongKey = await requestJson(server.url, "/api/simulation/error", {
        method: "POST",
        headers: { "X-API-Key": "wrong-task-4-test-key" },
        body: "{",
      });
      assert.equal(wrongKey.status, 401);
      assert.equal(wrongKey.body.error.code, "UNAUTHORIZED");

      const authenticatedMalformed = await requestJson(server.url, "/api/simulation/error", {
        method: "POST",
        headers: { "X-API-Key": "task-4-test-key" },
        body: "{",
      });
      assert.equal(authenticatedMalformed.status, 400);
      assert.equal(authenticatedMalformed.body.error.code, "INVALID_JSON");

      const authorized = await requestJson(server.url, "/api/devices", {
        headers: { "X-API-Key": "task-4-test-key" },
      });
      assert.equal(authorized.status, 200);

      const health = await requestJson(server.url, "/health");
      assert.equal(health.status, 200);
    } finally {
      delete process.env.API_AUTH_ENABLED;
      delete process.env.API_KEY;
    }
  });

  it("keeps all recovery endpoints usable at probability one", async () => {
    const enabled = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    });
    assert.equal(enabled.status, 200);

    assert.equal((await requestJson(server.url, "/health")).status, 200);
    assert.equal((await requestJson(server.url, "/api/simulation/latency", {
      method: "POST",
      body: JSON.stringify({ min: 0, max: 0 }),
    })).status, 200);
    assert.equal((await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    })).status, 200);
    assert.equal((await requestJson(server.url, "/api/simulation/reset", { method: "POST" })).status, 200);

    const reenabled = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    });
    assert.equal(reenabled.status, 200);
    assert.equal((await requestJson(server.url, "/api/reset", { method: "POST" })).status, 200);
    assert.equal((await requestJson(server.url, "/api/devices")).status, 200);
  });

  it("shares global simulation settings across legacy and new routes", async () => {
    const globalFailure = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    });
    assert.equal(globalFailure.status, 200);
    assert.equal((await requestJson(server.url, "/api/device/status")).status, 503);
    assert.equal((await requestJson(server.url, "/api/devices")).status, 503);

    assert.equal((await requestJson(server.url, "/api/simulation/reset", { method: "POST" })).status, 200);
    assert.equal((await requestJson(server.url, "/api/device/status")).status, 200);
    assert.equal((await requestJson(server.url, "/api/devices")).status, 200);

    const legacyEnabled = await requestJson(server.url, "/api/simulation/error", {
      method: "POST",
      body: JSON.stringify({ enabled: true }),
    });
    assert.equal(legacyEnabled.status, 200);
    assert.equal((await requestJson(server.url, "/api/device/status")).status, 503);
    assert.equal((await requestJson(server.url, "/api/devices")).status, 200);

    assert.equal((await requestJson(server.url, "/api/simulation/error", {
      method: "POST",
      body: JSON.stringify({ enabled: false }),
    })).status, 200);
    assert.equal((await requestJson(server.url, "/api/device/status")).status, 200);
  });
});

describe("final review regressions", () => {
  beforeEach(async () => {
    delete process.env.API_AUTH_ENABLED;
    delete process.env.API_KEY;
    const reset = await requestJson(server.url, "/api/reset", { method: "POST" });
    assert.equal(reset.status, 200);
  });

  it("rejects offline PATCH mutations without changing temperature or signal", async () => {
    const offline = await requestJson(server.url, "/api/devices/display-02/online", {
      method: "POST",
      body: JSON.stringify({ online: false }),
    });
    assert.equal(offline.status, 200);

    const response = await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 78, signal: 20 }),
    });
    assert.equal(response.status, 503);
    assert.equal(response.body.success, false);
    assert.equal(response.body.error.code, "DEVICE_UNAVAILABLE");

    const unchanged = await requestJson(server.url, "/api/devices/display-02");
    assert.equal(unchanged.body.temperature, 38);
    assert.equal(unchanged.body.signal, 90);
  });

  it("rejects offline bulk mutations while allowing online recovery", async () => {
    for (const deviceId of ["display-02", "matrix-01"]) {
      const offline = await requestJson(server.url, `/api/devices/${deviceId}/online`, {
        method: "POST",
        body: JSON.stringify({ online: false }),
      });
      assert.equal(offline.status, 200);
    }

    const bulk = await requestJson(server.url, "/api/devices/bulk", {
      method: "POST",
      body: JSON.stringify({
        deviceIds: ["display-02", "matrix-01"],
        command: { temperature: 99 },
      }),
    });
    assert.equal(bulk.status, 200);
    assert.deepEqual(
      bulk.body.results.map((result: any) => ({ deviceId: result.deviceId, success: result.success, code: result.error?.code })),
      [
        { deviceId: "display-02", success: false, code: "DEVICE_UNAVAILABLE" },
        { deviceId: "matrix-01", success: false, code: "DEVICE_UNAVAILABLE" },
      ],
    );

    const display = await requestJson(server.url, "/api/devices/display-02");
    const matrix = await requestJson(server.url, "/api/devices/matrix-01");
    assert.equal(display.body.temperature, 38);
    assert.equal(matrix.body.temperature, 45);

    const displayRecovery = await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ online: true }),
    });
    assert.equal(displayRecovery.status, 200);
    const changed = await requestJson(server.url, "/api/devices/display-02", {
      method: "PATCH",
      body: JSON.stringify({ temperature: 77 }),
    });
    assert.equal(changed.status, 200);

    const matrixRecovery = await requestJson(server.url, "/api/devices/bulk", {
      method: "POST",
      body: JSON.stringify({ deviceIds: ["matrix-01"], command: { online: true } }),
    });
    assert.deepEqual(matrixRecovery.body.results, [{ deviceId: "matrix-01", success: true }]);
  });

  it("redacts secret-shaped JSON and text bodies while preserving safe commands", async () => {
    const messages: string[] = [];
    const originalLog = console.log;
    console.log = (...args: any[]) => messages.push(args.join(" "));
    try {
      await requestJson(server.url, "/api/device/power", {
        method: "POST",
        body: JSON.stringify({
          power: false,
          apiKey: "json-api-key-secret",
          API_KEY: "json-api-key-uppercase-secret",
          "api-key": "json-api-key-dashed-secret",
          token: "json-token-secret",
          Password: "json-password-secret",
          nested: {
            authorization: "json-authorization-secret",
            access_token: "json-access-token-secret",
            clientSecret: "json-client-secret",
            safe: "visible-json-value",
          },
        }),
      });
      const textResponse = await fetch(`${server.url}/api/command`, {
        method: "POST",
        headers: { "Content-Type": "text/plain", "X-API-Key": "header-secret" },
        body: "VOLUME display-01 60\n",
      });
      assert.equal(textResponse.status, 200);
      const secretTextResponse = await fetch(`${server.url}/api/command`, {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "AUTHORIZATION: text-authorization-secret token=text-token-secret password text-password-secret\n",
      });
      assert.equal(secretTextResponse.status, 400);
      await requestJson(server.url, "/api/matrix/route", {
        method: "POST",
        body: JSON.stringify({ input: "HDMI2", output: "DISPLAY1" }),
      });
    } finally {
      console.log = originalLog;
    }

    assert.equal(messages.some((message) => message.includes("request POST /api/device/power") && message.includes('"power":false')), true);
    assert.equal(messages.some((message) => message.includes("visible-json-value")), true);
    assert.equal(messages.some((message) => message.includes("VOLUME display-01 60")), true);
    assert.equal(messages.some((message) => message.includes("state-change display-01 power") && message.includes('"oldValue":true') && message.includes('"newValue":false')), true);
    assert.equal(messages.some((message) => message.includes("state-change matrix-01 route") && message.includes("DISPLAY1")), true);
    for (const secret of [
      "json-api-key-secret",
      "json-api-key-uppercase-secret",
      "json-api-key-dashed-secret",
      "json-token-secret",
      "json-password-secret",
      "json-authorization-secret",
      "json-access-token-secret",
      "json-client-secret",
      "text-authorization-secret",
      "text-token-secret",
      "text-password-secret",
      "header-secret",
    ]) {
      assert.equal(messages.some((message) => message.includes(secret)), false, secret);
    }
  });

  it("returns structured errors for invalid per-request delays", async () => {
    for (const query of ["delay=-1", "delay=1.5", "delay=not-a-number", "delay=9007199254740992", "delay=1&delay=2"]) {
      const response = await requestJson(server.url, `/api/devices?${query}`);
      assert.equal(response.status, 400, query);
      assert.equal(response.body.success, false, query);
      assert.equal(response.body.error.code, "INVALID_DELAY", query);
    }
  });

  it("keeps valid delays bounded and recovery endpoints usable", async () => {
    const valid = await requestJson(server.url, "/api/devices?delay=1");
    assert.equal(valid.status, 200);

    const enabled = await requestJson(server.url, "/api/simulation/failure", {
      method: "POST",
      body: JSON.stringify({ enabled: true, statusCode: 503, probability: 1 }),
    });
    assert.equal(enabled.status, 200);
    const recovery = await requestJson(server.url, "/api/simulation/reset?delay=1", { method: "POST" });
    assert.equal(recovery.status, 200);
    assert.equal((await requestJson(server.url, "/api/devices")).status, 200);
  });

  it("closes active TCP clients during server cleanup", async () => {
    const tcpServer = createTcpServer();
    await new Promise<void>((resolve, reject) => {
      tcpServer.once("error", reject);
      tcpServer.listen(0, "127.0.0.1", resolve);
    });
    const port = (tcpServer.address() as AddressInfo).port;
    const client = createConnection({ host: "127.0.0.1", port });
    await new Promise<void>((resolve, reject) => {
      client.once("connect", resolve);
      client.once("error", reject);
    });

    const closePromise = new Promise<void>((resolve, reject) => {
      tcpServer.close((error) => (error ? reject(error) : resolve()));
    });
    closeActiveTcpSockets();
    await Promise.race([
      closePromise,
      new Promise<never>((_resolve, reject) => setTimeout(() => reject(new Error("TCP close timed out")), 250)),
    ]);
    assert.equal(tcpServer.listening, false);
    client.destroy();
  });
});

describe("scenario coverage", () => {
  beforeEach(async () => {
    delete process.env.API_AUTH_ENABLED;
    delete process.env.API_KEY;
    const reset = await requestJson(server.url, "/api/reset", { method: "POST" });
    assert.equal(reset.status, 200);
  });

  it("covers the normal scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/normal", { method: "POST" });
    assert.equal(response.status, 200);
    assert.deepEqual(getSimulation(), {
      latency: { enabled: false, min: 0, max: 0 },
      failure: { enabled: false, statusCode: 503, probability: 0 },
      legacyErrorEnabled: false,
    });
    const devices = await requestJson(server.url, "/api/devices");
    assert.equal(devices.body.find((device: any) => device.id === "display-01").power, true);
  });

  it("covers the meeting-room-start scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/meeting-room-start", { method: "POST" });
    assert.equal(response.status, 200);
    const devices = await requestJson(server.url, "/api/devices");
    const display = devices.body.find((device: any) => device.id === "display-01");
    assert.deepEqual({ power: display.power, input: display.input, volume: display.volume, online: display.online }, { power: false, input: "HDMI1", volume: 20, online: true });
    const routes = await requestJson(server.url, "/api/matrix/routes");
    assert.equal(routes.body.find((route: any) => route.output === "DISPLAY1").input, "HDMI2");
  });

  it("covers the device-offline scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/device-offline", { method: "POST" });
    assert.equal(response.status, 200);
    const device = await requestJson(server.url, "/api/devices/display-02");
    assert.equal(device.body.online, false);
    const recovery = await requestJson(server.url, "/api/devices/display-02/online", { method: "POST", body: JSON.stringify({ online: true }) });
    assert.equal(recovery.status, 200);
  });

  it("covers the overheating scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/overheating", { method: "POST" });
    assert.equal(response.status, 200);
    const devices = await requestJson(server.url, "/api/devices");
    assert.equal(devices.body.find((device: any) => device.id === "display-02").temperature, 78);
  });

  it("covers the signal-loss scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/signal-loss", { method: "POST" });
    assert.equal(response.status, 200);
    const devices = await requestJson(server.url, "/api/devices");
    assert.equal(devices.body.find((device: any) => device.id === "display-02").signal, 20);
  });

  it("covers the partial-failure scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/partial-failure", { method: "POST" });
    assert.equal(response.status, 200);
    const offline = await requestJson(server.url, "/api/devices/display-02");
    assert.equal(offline.body.online, false);
    const available = await requestJson(server.url, "/api/devices/display-01/power", { method: "POST", body: JSON.stringify({ power: false }) });
    assert.equal(available.status, 200);
  });

  it("covers the slow-network scenario configuration and reset", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/slow-network", { method: "POST" });
    assert.equal(response.status, 200);
    assert.deepEqual(getSimulation().latency, { enabled: true, min: 500, max: 3000 });
    const reset = await requestJson(server.url, "/api/reset", { method: "POST" });
    assert.equal(reset.status, 200);
    assert.deepEqual(getSimulation().latency, { enabled: false, min: 0, max: 0 });
  });

  it("covers the unstable-network scenario configuration and reset", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/unstable-network", { method: "POST" });
    assert.equal(response.status, 200);
    assert.deepEqual(getSimulation().failure, { enabled: true, statusCode: 503, probability: 0.5 });
    const reset = await requestJson(server.url, "/api/simulation/reset", { method: "POST" });
    assert.equal(reset.status, 200);
    assert.equal(getSimulation().failure.enabled, false);
  });

  it("covers the all-devices-off scenario", async () => {
    const response = await requestJson(server.url, "/api/simulation/scenario/all-devices-off", { method: "POST" });
    assert.equal(response.status, 200);
    const devices = await requestJson(server.url, "/api/devices");
    for (const id of ["display-01", "display-02"]) {
      assert.equal(devices.body.find((device: any) => device.id === id).power, false, id);
    }
  });
});
