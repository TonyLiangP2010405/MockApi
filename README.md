# Mock WyreStorm Device API

A small mock REST API and protocol server that behaves like a WyreStorm-style AV device/controller. It is built for learning and experimenting with Node-RED; no real hardware is required.

The environment provides:

- Node.js + TypeScript + Express HTTP APIs.
- A static developer panel for observing and changing mock state.
- SQLite persistence for the device collection.
- In-memory events, alerts, operations, matrix routes, simulation settings, and protocol subscriptions.
- Artificial latency, probabilistic failures, named scenarios, WebSocket events, and newline-delimited TCP commands.
- Terminal logging so you can watch Node-RED talk to the mock environment.

```text
Node-RED (localhost:1880) --HTTP/WebSocket/TCP--> Mock WyreStorm environment
```

## Connection endpoints

When started with the default configuration, the services are:

```text
HTTP:      http://localhost:3000
Panel:     http://localhost:3000
WebSocket: ws://localhost:3000/ws/events
TCP:       localhost:9000
```

The HTTP and TCP servers bind to loopback (`127.0.0.1`). Change their ports with the environment variables described below. The root HTTP URL serves the static developer panel; the REST API is under `/api`.

## Project structure

```text
MockApi/
├── package.json
├── tsconfig.json
├── README.md
├── wyrestorm.db                 # SQLite file, created automatically
├── public/
│   └── index.html                # Static developer/control panel
├── src/
│   ├── app.ts                   # Express app, middleware, route mounting, errors
│   ├── index.ts                 # HTTP, WebSocket, and TCP startup/shutdown
│   ├── db.ts                    # SQLite key/value storage
│   ├── middleware/
│   │   ├── auth.ts              # Optional X-API-Key protection for /api
│   │   └── simulation.ts         # Delay and probabilistic failure middleware
│   ├── models/types.ts           # Device, event, alert, and operation contracts
│   ├── routes/                  # HTTP endpoint modules
│   ├── services/                # Device, matrix, telemetry, command, and scenario logic
│   ├── state/                   # Device persistence and transient runtime stores
│   ├── tcp/server.ts             # Newline-delimited TCP command server
│   └── websocket/events.ts       # WebSocket event mapping and broadcasting
└── test/                        # Node test runner coverage for HTTP, panel, and WebSocket
```

## Install, start, test, and compile

Install the existing dependencies:

```bash
npm install
```

Start in development mode with `tsx watch`:

```bash
npm run dev
```

Start once without the file watcher:

```bash
npm start
```

Run the complete test suite:

```bash
npm test
```

Run the TypeScript compiler check. The `build` script intentionally runs `tsc --noEmit`, so it checks the project without creating a `dist/` directory:

```bash
npm run build
# Equivalent direct compiler check:
npx tsc --noEmit
```

The server logs the HTTP, WebSocket, and TCP listening addresses after startup. Keep the terminal open to see request and protocol logging.

## Configuration

The process reads these environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `3000` | HTTP and WebSocket port. The WebSocket endpoint uses the same port. |
| `TCP_PORT` | `9000` | Newline-delimited TCP command port. It must be an integer from `0` through `65535`; `0` asks the OS for an ephemeral port. |
| `API_AUTH_ENABLED` | disabled unless exactly `true` | When set to `true`, require an API key for every `/api` request. `/health` and `/` remain public. |
| `API_KEY` | `node-red-demo-key` | Expected value of the `X-API-Key` header when API authentication is enabled. |

For example:

```bash
PORT=3000 TCP_PORT=9000 API_AUTH_ENABLED=true API_KEY=node-red-demo-key npm start
```

With authentication enabled, add the header to API requests:

```bash
curl -H "X-API-Key: node-red-demo-key" http://localhost:3000/api/devices
```

The health endpoint does not require the API key:

```bash
curl http://localhost:3000/health
```

`API_AUTH_ENABLED` applies to HTTP requests under `/api` only. The WebSocket event stream and TCP command service do not consume an `X-API-Key` header.

## State, persistence, and reset semantics

The default environment has three devices:

- `display-01` — `Meeting Room Display`, a display that starts online, powered on, on `HDMI1`, volume `40`, temperature `42`, and signal `95`.
- `display-02` — `Lobby Display`, a display that starts online, powered off, on `HDMI2`, volume `30`, temperature `38`, and signal `90`.
- `matrix-01` — `Main Matrix`, a matrix device that starts online with temperature `45`.

Display devices support power, input (`HDMI1` through `HDMI4`), volume (`0` through `100`), mute, online/offline state, temperature, and signal. Matrix devices support online/offline state and temperature; they are not display-control targets.

### SQLite-persisted state

`wyrestorm.db` is a single SQLite file in the project directory. It is created automatically; no database server or schema setup is needed. The complete device collection is written after device mutations and is loaded again on restart. The legacy `display-01` state is also kept in the compatibility storage key used by the legacy endpoints.

Consequently, changes such as power, input, volume, mute, online state, temperature, and signal survive a process restart. A telemetry read can also update the stored temperature and signal values with the generated bounded drift.

### In-memory transient state

The following state is intentionally runtime-only:

- Event history.
- Alerts and their acknowledgement state.
- Reboot operations and their pending timers.
- Matrix routes.
- Simulation latency, failure, and legacy-error settings.
- Telemetry phase/baseline bookkeeping and other runtime timers.
- WebSocket subscriptions, which end when the client socket closes or the process shuts down; `POST /api/reset` does not clear them.

The HTTP and TCP protocols share the same in-process device state. A control made over TCP is visible through HTTP, and vice versa.

### Full environment reset

`POST /api/reset` restores the default devices and matrix routes, clears events and alerts, cancels and removes tracked operations, resets all simulation settings, and writes the default device collection to SQLite. It resets environment state only; it does not clear WebSocket subscriptions. It is the fastest way to return to a known test state:

```bash
curl -X POST http://localhost:3000/api/reset \
  -H "Content-Type: application/json" \
  -d '{}'
```

`POST /api/simulation/reset` resets only latency, failure, and legacy-error simulation. It does not restore devices, routes, events, alerts, or operations.

A named scenario first performs the same full environment reset and then applies its scenario changes. The reset baseline is reproducible, but `slow-network` latency is intentionally variable within its configured range and `unstable-network` failures are intentionally probabilistic. Applying a scenario also discards prior transient state and device changes.

Available scenario names:

```text
meeting-room-start
device-offline
overheating
signal-loss
partial-failure
slow-network
unstable-network
all-devices-off
normal
```

There is no automatic remediation in the backend. A scenario creates conditions for Node-RED to observe and handle.

## HTTP API conventions

All API URLs below are relative to `http://localhost:3000`. JSON request bodies require `Content-Type: application/json`. The raw command endpoint requires `Content-Type: text/plain`.

Every normal domain or middleware error uses this shape:

```json
{
  "success": false,
  "error": {
    "code": "DEVICE_UNAVAILABLE",
    "message": "Device unavailable"
  }
}
```

The HTTP status and `error.code` identify the failure. Common codes include `DEVICE_NOT_FOUND` (`404`), `DEVICE_UNAVAILABLE` (`503`), `DEVICE_NOT_CONTROLLABLE` (`409`), validation codes such as `INVALID_INPUT` and `INVALID_VOLUME` (`400`), `UNAUTHORIZED` (`401`), and `SIMULATED_503` when failure simulation is active. Malformed JSON returns `INVALID_JSON` with HTTP `400`.

The raw command protocol deliberately returns plain text such as `ERR INVALID_COMMAND`, and the legacy `POST /api/simulation/error` validation response retains its compatibility string. Those are exceptions to the JSON error shape.

An offline device can still be queried. An offline control is rejected:

```bash
# Put display-02 offline; this succeeds and returns the full device object.
curl -X POST http://localhost:3000/api/devices/display-02/online \
  -H "Content-Type: application/json" \
  -d '{"online":false}'

# Querying known state still works with HTTP 200.
curl http://localhost:3000/api/devices/display-02

# Controlling an offline display returns HTTP 503 DEVICE_UNAVAILABLE.
curl -i -X POST http://localhost:3000/api/devices/display-02/power \
  -H "Content-Type: application/json" \
  -d '{"power":true}'
```

## Complete endpoint table

`:id` and `:operationId` are URL path placeholders. Replace them with values such as `display-01` and `op-1`.

| Method | Endpoint | Request body / query | Response | Purpose |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | None | `200` JSON: `{ status: "ok", service: "mock-wyrestorm", uptime: number }` | Liveness check; public even when API auth is enabled. |
| `GET` | `/` | None | `200` HTML document | Serves the static developer/control panel. |
| `GET` | `/api/device/status` | None; optional `?delay=<ms>` | `200` JSON: `{ success: true, device: <display-01> }` | Legacy status query for `display-01`. |
| `POST` | `/api/device/power` | `{ "power": boolean }` | `200` JSON: `{ success: true, power: boolean }` | Legacy power control for `display-01`. |
| `POST` | `/api/device/input` | `{ "input": "HDMI1" }` | `200` JSON: `{ success: true, input: "HDMI1" }` | Legacy HDMI input control for `display-01`. |
| `POST` | `/api/device/volume` | `{ "volume": 0..100 }` | `200` JSON: `{ success: true, volume: number }` | Legacy volume control for `display-01`. |
| `POST` | `/api/device/mute` | `{ "muted": boolean }` | `200` JSON: `{ success: true, muted: boolean }` | Legacy mute control for `display-01`. |
| `GET` | `/api/devices` | None; optional `?delay=<ms>` | `200` JSON array of all three device objects | List the current device collection. |
| `GET` | `/api/devices/:id` | None; optional `?delay=<ms>` | `200` JSON: one device object | Query a display or matrix by ID; offline state remains queryable. |
| `PATCH` | `/api/devices/:id` | Partial object containing supported fields: `power`, `input`, `volume`, `muted`, `online`, `temperature`, `signal` | `200` JSON: updated device object | Apply one or more validated state changes and emit state-change events. |
| `POST` | `/api/devices/:id/power` | `{ "power": boolean }` | `200` JSON: `{ success: true, device: <display> }` | Control display power. |
| `POST` | `/api/devices/:id/input` | `{ "input": "HDMI1" }` | `200` JSON: `{ success: true, device: <display> }` | Select a display HDMI input. |
| `POST` | `/api/devices/:id/volume` | `{ "volume": 0..100 }` | `200` JSON: `{ success: true, device: <display> }` | Set display volume. |
| `POST` | `/api/devices/:id/mute` | `{ "muted": boolean }` | `200` JSON: `{ success: true, device: <display> }` | Set display mute state. This route is also available for dynamic devices. |
| `POST` | `/api/devices/:id/online` | `{ "online": boolean }` | `200` JSON: `{ success: true, device: <device> }` | Mark any known device online or offline. |
| `POST` | `/api/devices/:id/reboot` | None or `{}` | `202` JSON: `{ success: true, operationId: "op-1", status: "pending" }` | Start an asynchronous 750 ms reboot operation. |
| `POST` | `/api/devices/bulk` | `{ "deviceIds": ["display-01"], "command": { "power": true } }` | `200` JSON: `{ success: boolean, results: [{ deviceId, success, error? }] }` | Apply one patch command independently to each requested device. Partial failures remain in the per-device results. |
| `GET` | `/api/matrix/routes` | None | `200` JSON array of `{ input, output }` routes | Read current matrix output routing. |
| `POST` | `/api/matrix/route` | `{ "input": "HDMI2", "output": "DISPLAY1" }` | `200` JSON: `{ success: true, route: { input, output } }` | Route an input to an output and emit a route event. |
| `GET` | `/api/telemetry` | None | `200` JSON array of `{ deviceId, temperature, signal, timestamp }` for displays | Read bounded, gently drifting display telemetry and update shared display metrics. |
| `GET` | `/api/data/json` | None | `200` JSON array of `{ device, power, volume }` records | Return display power and volume as JSON for format experiments. |
| `GET` | `/api/data/csv` | None | `200` `text/csv`: header `device,power,volume` plus display rows | Return the same display records as CSV. |
| `GET` | `/api/data/xml` | None | `200` `application/xml`: `<devices><device>...</device></devices>` | Return the same display records as XML. |
| `GET` | `/api/data/text` | None | `200` `text/plain`: one `device: power=... volume=...` line per display | Return simple human-readable text records. |
| `GET` | `/api/events` | Optional `page`, `limit`, `type`, `deviceId`; default page `1`, limit `20`, maximum limit `100` | `200` JSON: `{ data: [event], pagination: { page, limit, total, pages } }` | Read newest-first in-memory event history with filtering and pagination. |
| `DELETE` | `/api/events` | None | `200` JSON: `{ success: true, deleted: number }` | Clear all in-memory events. |
| `GET` | `/api/alerts` | None | `200` JSON array of alert objects | Read generated high-temperature, low-signal, and offline-device alerts with their current acknowledgement state. Acknowledged and condition-cleared records remain in memory until reset. |
| `POST` | `/api/alerts/:id/acknowledge` | None or `{}` | `200` JSON: acknowledged alert object | Mark one existing alert acknowledged. |
| `GET` | `/api/operations/:operationId` | None | `200` JSON operation `{ operationId, deviceId, type, status, message?, timestamp }` | Poll a reboot operation; status is `pending`, `completed`, or `failed`. |
| `POST` | `/api/command` | Plain text command line; `Content-Type: text/plain` | `200` text such as `OK VOLUME display-01 55`; invalid commands return `400` text `ERR ...` | Execute one raw command over HTTP. |
| `POST` | `/api/simulation/latency` | `{ "min": number, "max": number }` | `200` JSON: `{ success: true, simulation: <config> }` | Enable random global latency between the two bounds; `{ min: 0, max: 0 }` disables it. |
| `POST` | `/api/simulation/failure` | `{ "enabled": boolean, "statusCode": 400\|401\|404\|409\|429\|500\|503, "probability": 0..1 }` | `200` JSON: `{ success: true, simulation: <config> }` | Enable probabilistic failures for API requests. |
| `POST` | `/api/simulation/error` | `{ "enabled": boolean }` | `200` JSON: `{ success: true, errorSimulation: boolean }` | Legacy compatibility toggle; when enabled, legacy `/api/device/*` calls return simulated `503`. |
| `POST` | `/api/simulation/reset` | None or `{}` | `200` JSON: `{ success: true, simulation: <default config> }` | Clear latency, failure, and legacy-error simulation only. |
| `POST` | `/api/simulation/scenario/:name` | None or `{}`; names listed above | `200` JSON: `{ success: true, scenario: "name" }` | Reset the environment and apply a named condition; reset baselines are reproducible, but network latency/failure behavior remains variable by design. |
| `POST` | `/api/reset` | None or `{}` | `200` JSON: `{ success: true }` | Reset devices, routes, events, alerts, operations, timers, and simulation settings. |

The optional `?delay=<ms>` query parameter is accepted by API requests through the simulation middleware. It adds a fixed delay capped at 30 seconds; configured global latency may be added as well. Recovery endpoints remain usable so a failed simulation can be turned off.

## Device control and bulk examples

Set `BASE` once for the remaining examples:

```bash
BASE=http://localhost:3000
```

Read health, the panel, the legacy status, and the complete device collection:

```bash
curl -sS "$BASE/health"
curl -sS "$BASE/"
curl -sS "$BASE/api/device/status"
curl -sS "$BASE/api/devices"
curl -sS "$BASE/api/devices/display-01"
```

Use the legacy control group:

```bash
curl -sS -X POST "$BASE/api/device/power" \
  -H "Content-Type: application/json" \
  -d '{"power":false}'

curl -sS -X POST "$BASE/api/device/input" \
  -H "Content-Type: application/json" \
  -d '{"input":"HDMI2"}'

curl -sS -X POST "$BASE/api/device/volume" \
  -H "Content-Type: application/json" \
  -d '{"volume":55}'

curl -sS -X POST "$BASE/api/device/mute" \
  -H "Content-Type: application/json" \
  -d '{"muted":true}'
```

Use dynamic device control and a multi-property patch:

```bash
curl -sS -X POST "$BASE/api/devices/display-02/power" \
  -H "Content-Type: application/json" \
  -d '{"power":true}'

curl -sS -X POST "$BASE/api/devices/display-02/input" \
  -H "Content-Type: application/json" \
  -d '{"input":"HDMI3"}'

curl -sS -X POST "$BASE/api/devices/display-02/volume" \
  -H "Content-Type: application/json" \
  -d '{"volume":65}'

curl -sS -X POST "$BASE/api/devices/display-02/mute" \
  -H "Content-Type: application/json" \
  -d '{"muted":false}'

curl -sS -X PATCH "$BASE/api/devices/display-01" \
  -H "Content-Type: application/json" \
  -d '{"muted":false,"temperature":44,"signal":92}'
```

Mark a device offline, query it, then bring it back online:

```bash
curl -sS -X POST "$BASE/api/devices/display-02/online" \
  -H "Content-Type: application/json" \
  -d '{"online":false}'

curl -sS "$BASE/api/devices/display-02"

curl -sS -X POST "$BASE/api/devices/display-02/online" \
  -H "Content-Type: application/json" \
  -d '{"online":true}'
```

Apply one command to several devices. The request succeeds at HTTP level even when individual results fail:

```bash
curl -sS -X POST "$BASE/api/devices/bulk" \
  -H "Content-Type: application/json" \
  -d '{"deviceIds":["display-01","display-02","matrix-01"],"command":{"power":true}}'
```

## Matrix and telemetry examples

Read the default routes and change one output:

```bash
curl -sS "$BASE/api/matrix/routes"

curl -sS -X POST "$BASE/api/matrix/route" \
  -H "Content-Type: application/json" \
  -d '{"input":"HDMI2","output":"DISPLAY1"}'

curl -sS "$BASE/api/matrix/routes"
```

Read telemetry. Each response contains the two display records and a numeric timestamp:

```bash
curl -sS "$BASE/api/telemetry"
```

## Data format examples

The same display power/volume records are available in four formats:

```bash
curl -sS "$BASE/api/data/json"
curl -sS "$BASE/api/data/csv"
curl -sS "$BASE/api/data/xml"
curl -sS "$BASE/api/data/text"
```

Representative output shapes are:

```json
[
  { "device": "display-01", "power": true, "volume": 40 },
  { "device": "display-02", "power": false, "volume": 30 }
]
```

```text
# CSV
 device,power,volume
 display-01,true,40
 display-02,false,30
```

```xml
<devices><device><id>display-01</id><power>true</power><volume>40</volume></device><device><id>display-02</id><power>false</power><volume>30</volume></device></devices>
```

```text
display-01: power=true volume=40
display-02: power=false volume=30
```

The actual CSV output has no leading spaces and includes a trailing newline. XML includes both display records.

## Events and alerts examples

Cause a state event, then query newest-first history with filters and pagination:

```bash
curl -sS -X POST "$BASE/api/device/power" \
  -H "Content-Type: application/json" \
  -d '{"power":false}'

curl -sS "$BASE/api/events?page=1&limit=20"
curl -sS "$BASE/api/events?type=POWER_CHANGED&page=1&limit=10"
curl -sS "$BASE/api/events?deviceId=display-01&page=1&limit=10"
```

The event response is shaped like this:

```json
{
  "data": [
    {
      "id": "event-...",
      "type": "POWER_CHANGED",
      "deviceId": "display-01",
      "property": "power",
      "oldValue": true,
      "newValue": false,
      "timestamp": 0
    }
  ],
  "pagination": { "page": 1, "limit": 20, "total": 1, "pages": 1 }
}
```

Clear the in-memory event history:

```bash
curl -sS -X DELETE "$BASE/api/events"
```

Create an alert by setting a high temperature, list alerts, and acknowledge it. The `jq` command is only used to extract the generated ID:

```bash
curl -sS -X PATCH "$BASE/api/devices/display-02" \
  -H "Content-Type: application/json" \
  -d '{"temperature":78}'

curl -sS "$BASE/api/alerts"
ALERT_ID="$(curl -sS "$BASE/api/alerts" | jq -r 'map(select(.type == "HIGH_TEMPERATURE"))[0].id')"
curl -sS -X POST "$BASE/api/alerts/$ALERT_ID/acknowledge" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Alerts are generated for temperature above `70`, display signal below `30`, and offline devices. An active condition does not create duplicate alerts until that condition clears.

## Reboot operations and polling

A reboot returns immediately with a pending operation. Poll the operation resource after the asynchronous 750 ms completion window:

```bash
REBOOT_RESPONSE="$(curl -sS -X POST "$BASE/api/devices/display-01/reboot" \
  -H "Content-Type: application/json" \
  -d '{}')"
OPERATION_ID="$(printf '%s' "$REBOOT_RESPONSE" | jq -r '.operationId')"

curl -sS "$BASE/api/operations/$OPERATION_ID"
sleep 1
curl -sS "$BASE/api/operations/$OPERATION_ID"
```

A completed operation reports `status: "completed"`. If the device is offline, the operation eventually reports `status: "failed"` and `message: "Device is offline"`; an operation started while legacy error simulation is active can fail with `Device unavailable`. Reset removes pending operations and cancels their timers, so polling an operation after a full reset returns `OPERATION_NOT_FOUND`.

## Simulation and scenario examples

Configure random latency and use a per-request fixed delay:

```bash
curl -sS -X POST "$BASE/api/simulation/latency" \
  -H "Content-Type: application/json" \
  -d '{"min":500,"max":3000}'

time curl -sS "$BASE/api/devices?delay=2000"
```

Enable a failure for every eligible request, observe the structured `503`, then reset simulation:

```bash
curl -sS -X POST "$BASE/api/simulation/failure" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"statusCode":503,"probability":1}'

curl -i "$BASE/api/devices"

curl -sS -X POST "$BASE/api/simulation/reset" \
  -H "Content-Type: application/json" \
  -d '{}'
```

The legacy error toggle affects only `/api/device/*` routes, preserving the original single-device compatibility behavior:

```bash
curl -sS -X POST "$BASE/api/simulation/error" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true}'

curl -i "$BASE/api/device/status"

curl -sS -X POST "$BASE/api/simulation/error" \
  -H "Content-Type: application/json" \
  -d '{"enabled":false}'
```

Apply a scenario. Scenarios reset the environment first, then make their named changes:

```bash
curl -sS -X POST "$BASE/api/simulation/scenario/unstable-network" \
  -H "Content-Type: application/json" \
  -d '{}'

# The configured 503 failure has probability 0.5.
curl -sS "$BASE/api/devices"

# Full reset restores normal state and clears the scenario.
curl -sS -X POST "$BASE/api/reset" \
  -H "Content-Type: application/json" \
  -d '{}'
```

The available scenario behavior is:

| Scenario | Condition after the initial reset |
| --- | --- |
| `normal` | Default state only. |
| `meeting-room-start` | Powers `display-01` off, sets volume to `20`, and routes `HDMI2` to `DISPLAY1`. |
| `device-offline` | Takes `display-02` offline. |
| `partial-failure` | Takes `display-02` offline to create a per-device failure case. |
| `overheating` | Sets `display-02` temperature to `78`. |
| `signal-loss` | Sets `display-02` signal to `20`. |
| `slow-network` | Enables random latency from `500` to `3000` ms. |
| `unstable-network` | Enables HTTP `503` failures with probability `0.5`. |
| `all-devices-off` | Powers both display devices off. |

## Raw HTTP and TCP command examples

The raw HTTP command endpoint accepts one newline-delimited command body. Supported commands are:

```text
POWER <device-id> ON|OFF
INPUT <device-id> HDMI1|HDMI2|HDMI3|HDMI4
VOLUME <device-id> <0-100>
ROUTE <HDMI input> <DISPLAY output>
STATUS <device-id>
```

Send a text command over HTTP. Always set `Content-Type: text/plain`:

```bash
printf 'VOLUME display-01 55\n' | curl -sS -X POST "$BASE/api/command" \
  -H "Content-Type: text/plain" \
  --data-binary @-

printf 'STATUS display-01\n' | curl -sS -X POST "$BASE/api/command" \
  -H "Content-Type: text/plain" \
  --data-binary @-
```

Responses are plain text, for example `OK VOLUME display-01 55` or `OK STATUS display-01 {"id":"display-01",...}`. Invalid commands return HTTP `400` and an `ERR ...` line.

The TCP service on `localhost:9000` uses the same parser and state. Each command must end with a newline; responses are newline-delimited and preserve request order:

```bash
printf 'POWER display-01 OFF\nINPUT display-01 HDMI2\nSTATUS display-01\n' \
  | nc localhost 9000
```

The same raw command grammar is available to Node-RED TCP nodes. TCP has no HTTP headers or JSON envelope.

## WebSocket event stream

Connect a WebSocket client to:

```text
ws://localhost:3000/ws/events
```

The server broadcasts JSON messages when relevant mock events occur. The normalized event types include:

- `DEVICE_STATE_CHANGED` for power, input, volume, mute, and generic device property changes.
- `DEVICE_ONLINE` and `DEVICE_OFFLINE` for connectivity changes.
- `ROUTE_CHANGED` with `input` and `output` fields.
- `TEMPERATURE_WARNING` when a temperature state change exceeds the warning threshold.
- `OPERATION_COMPLETED` for completed or failed reboot operations; inspect `status` and optional `message`.
- `SIMULATED_ERROR` for emitted simulated failures.

Each message includes an event `timestamp`; messages also preserve useful metadata such as `deviceId`, `property`, `oldValue`, `newValue`, `operationId`, `status`, `code`, and `message` when available. The WebSocket stream is live-only and has no replay endpoint; use `/api/events` for history.

A browser or Node-RED WebSocket client can observe a state change while another client uses the panel, REST API, or TCP server to cause it.

## Node-RED Experiment Ideas

This backend is intentionally a stimulus and observation environment, not an automation engine. Use Node-RED to decide what conditions mean, branch on values, transform records, retry failures, schedule work, orchestrate operations, aggregate results, and apply business rules.

| Node-RED concept | Backend capability to experiment with |
| --- | --- |
| **Split** | Split the array from `/api/devices`, `/api/telemetry`, bulk results, or paginated event `data` into one message per device/event. |
| **Switch** | Branch on device `type`, `online`, `power`, telemetry `temperature`/`signal`, event `type`, alert `severity`, operation `status`, or HTTP status. |
| **Change** | Rename fields, move a device ID into a topic, set request headers, or normalize records returned by the JSON/CSV/XML/text endpoints. |
| **Sort** | Order `/api/devices`, telemetry records, alerts, or event pages by temperature, signal, severity, timestamp, or device ID. |
| **Join** | Reassemble split devices, telemetry records, bulk results, or event pages into an aggregate message. |
| **Batch** | Send device IDs or control commands in groups to `/api/devices/bulk`, or batch telemetry and event records before processing. |
| **Function** | Calculate thresholds, construct a patch body, correlate `operationId`, parse raw command text, or implement a custom policy while keeping that logic in Node-RED. |
| **Range** | Map telemetry values into bands for display, warning, or critical handling before a Switch node. |
| **Delay** | Wait before polling `/api/operations/:operationId`, spread bulk controls, or model a recovery window after an offline or simulated-failure response. |
| **Trigger** | Emit a follow-up poll, timeout branch, notification, or reset request after a reboot starts or an event arrives. |
| **Catch** | Catch HTTP Request failures from offline controls and `/api/simulation/failure`; route `DEVICE_UNAVAILABLE` and `SIMULATED_503` into retry or fallback handling. |
| **Status** | Surface HTTP status codes, WebSocket disconnects, TCP errors, operation failures, and current device online state in a flow status display. |
| **Complete** | Detect completion of HTTP requests, TCP writes, or a reboot-polling branch before joining or notifying downstream nodes. |
| **JSON** | Parse `/api/data/json`, REST responses, WebSocket messages, and the JSON suffix in raw `STATUS` responses; serialize control request bodies. |
| **CSV** | Parse `/api/data/csv`, then split, sort, or aggregate the display rows; compare CSV parsing with the equivalent JSON records. |
| **XML** | Parse `/api/data/xml` and compare XML extraction with JSON and CSV; use the XML node to select device IDs and values. |
| **HTTP Request** | Call health, device, matrix, telemetry, data, event, alert, operation, simulation, reset, and command endpoints. Set `Content-Type` explicitly and add `X-API-Key` when enabled. |
| **WebSocket** | Use a WebSocket input to consume `/ws/events`, then Switch on normalized event types and Trigger follow-up queries or controls. |
| **TCP** | Use TCP nodes against `localhost:9000` for newline-delimited `POWER`, `INPUT`, `VOLUME`, `ROUTE`, and `STATUS` commands and `OK`/`ERR` response parsing. |
| **Context** | Store the last device snapshot, event cursor/page, alert acknowledgement state, or `operationId` in node, flow, or global context between messages. |
| **Subflows** | Package a repeatable pattern such as “call a device, classify the response, retry once, and report status” without adding that orchestration to the backend. |
| **Link nodes** | Connect a device-control branch to a shared alert, logging, or reset branch across tabs without coupling the mock API to a particular flow layout. |
| **Template** | Render JSON, CSV, XML, or plain-text responses into human-readable messages, notifications, or debug output. |

Useful experiment groupings include:

- `/api/devices` for Split, Switch, Change, Sort, Join, Batch, Function, and flow/global context exercises.
- `/api/telemetry` for Range, Switch, Sort, Split, Join, and Function threshold exercises.
- `/api/data/csv`, `/api/data/xml`, and `/api/data/text` for HTTP Request, CSV, XML, JSON, Template, and Change parsing comparisons.
- `/api/simulation/failure` and `/api/simulation/scenario/unstable-network` for Catch, Delay, Trigger, retry branches, and Status handling.
- `/api/devices/:id/reboot` plus `/api/operations/:operationId` for Delay, Trigger, Complete, polling, timeout, and success/failure branching.
- `/ws/events` for WebSocket input, Switch, Trigger, Status, and live event correlation.
- `localhost:9000` for TCP nodes, raw command parsing, ordered replies, and protocol error handling.
- Bulk control and event pagination for Split, Batch, Join, Sort, aggregation, and context-based paging.
- The root control panel for external state changes that Node-RED can observe through REST, WebSocket, and subsequent telemetry/event reads.

Conditions, branching, transformations, retries, scheduling, orchestration, aggregation, and automation rules remain in Node-RED. The backend only exposes controllable mock state and predictable stimuli so those experiments can be tested repeatedly.

## Quick smoke test

With `npm run dev` or `npm start` running in another terminal:

```bash
curl -sS http://localhost:3000/health
curl -sS http://localhost:3000/api/devices
curl -sS http://localhost:3000/api/matrix/routes
curl -sS http://localhost:3000/api/telemetry
printf 'STATUS display-01\n' | nc localhost 9000
```

Open `http://localhost:3000` in a browser to inspect the panel. Use `POST /api/reset` before a new experiment when you need deterministic default state.
