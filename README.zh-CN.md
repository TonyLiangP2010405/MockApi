# Mock WyreStorm 设备 API

这是一个小型模拟 REST API 和协议服务器，行为类似 WyreStorm 风格的 AV 设备/控制器。它用于学习和试验 Node-RED，不需要真实硬件。

该环境提供：

- Node.js + TypeScript + Express HTTP API。
- 用于观察和修改模拟状态的静态开发者控制面板。
- 用于持久化设备集合的 SQLite 存储。
- 保存在内存中的事件、告警、操作、矩阵路由、模拟设置和协议订阅。
- 人工延迟、概率性失败、命名场景、WebSocket 事件以及以换行分隔的 TCP 命令。
- 终端日志，让你可以观察 Node-RED 如何与模拟环境交互。

```text
Node-RED（localhost:1880） --HTTP/WebSocket/TCP--> Mock WyreStorm 模拟环境
```

## 连接端点

使用默认配置启动时，各服务地址如下：

```text
HTTP:      http://localhost:3000
Panel:     http://localhost:3000
WebSocket: ws://localhost:3000/ws/events
TCP:       localhost:9000
```

HTTP 和 TCP 服务器绑定到回环地址（`127.0.0.1`）。可以通过下文介绍的环境变量修改端口。根 HTTP URL 提供静态开发者控制面板；REST API 位于 `/api` 下。

## 项目结构

```text
MockApi/
├── package.json
├── tsconfig.json
├── README.md
├── wyrestorm.db                 # SQLite 文件，自动创建
├── public/
│   └── index.html                # 静态开发者/控制面板
├── src/
│   ├── app.ts                   # Express 应用、中间件、路由挂载和错误处理
│   ├── index.ts                 # HTTP、WebSocket 和 TCP 的启动/关闭
│   ├── db.ts                    # SQLite 键值存储
│   ├── middleware/
│   │   ├── auth.ts              # /api 的可选 X-API-Key 保护
│   │   └── simulation.ts         # 延迟和概率性失败中间件
│   ├── models/types.ts           # 设备、事件、告警和操作契约
│   ├── routes/                  # HTTP 端点模块
│   ├── services/                # 设备、矩阵、遥测、命令和场景逻辑
│   ├── state/                   # 设备持久化和临时运行时存储
│   ├── tcp/server.ts             # 以换行分隔的 TCP 命令服务器
│   └── websocket/events.ts       # WebSocket 事件映射和广播
└── test/                        # HTTP、控制面板和 WebSocket 的 Node 测试运行器覆盖
```

## 安装、启动、测试和编译

安装现有依赖：

```bash
npm install
```

使用 `tsx watch` 以开发模式启动：

```bash
npm run dev
```

不使用文件监听器、只启动一次：

```bash
npm start
```

运行完整测试套件：

```bash
npm test
```

运行 TypeScript 编译器检查。`build` 脚本有意执行 `tsc --noEmit`，因此只检查项目，不创建 `dist/` 目录：

```bash
npm run build
# 等价的直接编译器检查：
npx tsc --noEmit
```

服务器启动后会记录 HTTP、WebSocket 和 TCP 的监听地址。保持该终端打开，即可查看请求和协议日志。

## 配置

进程读取以下环境变量：

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `PORT` | `3000` | HTTP 和 WebSocket 端口。WebSocket 端点使用同一个端口。 |
| `TCP_PORT` | `9000` | 以换行分隔的 TCP 命令端口。必须是 `0` 到 `65535` 之间的整数；`0` 表示请求操作系统分配临时端口。 |
| `API_AUTH_ENABLED` | 除非严格等于 `true`，否则禁用 | 设置为 `true` 时，所有 `/api` 请求都需要 API key。`/health` 和 `/` 仍然公开。 |
| `API_KEY` | `node-red-demo-key` | 启用 API 鉴权时，`X-API-Key` 请求头应使用的值。 |

示例：

```bash
PORT=3000 TCP_PORT=9000 API_AUTH_ENABLED=true API_KEY=node-red-demo-key npm start
```

启用鉴权后，为 API 请求添加请求头：

```bash
curl -H "X-API-Key: node-red-demo-key" http://localhost:3000/api/devices
```

健康检查端点不需要 API key：

```bash
curl http://localhost:3000/health
```

`API_AUTH_ENABLED` 只作用于 `/api` 下的 HTTP 请求。WebSocket 事件流和 TCP 命令服务不会读取 `X-API-Key` 请求头。

## 状态、持久化和重置语义

默认环境包含三个设备：

- `display-01` — `Meeting Room Display`，一个初始在线、已开机、输入为 `HDMI1`、音量为 `40`、温度为 `42`、信号为 `95` 的显示设备。
- `display-02` — `Lobby Display`，一个初始在线、已关机、输入为 `HDMI2`、音量为 `30`、温度为 `38`、信号为 `90` 的显示设备。
- `matrix-01` — `Main Matrix`，一个初始在线、温度为 `45` 的矩阵设备。

显示设备支持电源、输入（`HDMI1` 到 `HDMI4`）、音量（`0` 到 `100`）、静音、在线/离线状态、温度和信号。矩阵设备支持在线/离线状态和温度；它们不是显示控制目标。

### SQLite 持久化状态

`wyrestorm.db` 是项目目录中的单个 SQLite 文件。它会自动创建；不需要数据库服务器或 schema 初始化。设备发生变化后，完整设备集合会写入数据库，并在重启后重新加载。legacy `display-01` 状态也会保存在 legacy 端点使用的兼容存储键中。

因此，电源、输入、音量、静音、在线状态、温度和信号等变更会在进程重启后保留。读取遥测数据时，也可能使用生成的有界漂移更新存储的温度和信号值。

### 内存临时状态

以下状态有意只保存在运行时：

- 事件历史。
- 告警及其确认状态。
- 重启操作及其等待中的定时器。
- 矩阵路由。
- 延迟、失败和 legacy-error 模拟设置。
- 遥测阶段/基线记录以及其他运行时定时器。
- WebSocket 订阅。客户端 socket 关闭或进程停止时订阅结束；`POST /api/reset` 不会清除订阅。

HTTP 和 TCP 协议共享同一份进程内设备状态。通过 TCP 执行的控制可以通过 HTTP 看到，反之亦然。

### 完整环境重置

`POST /api/reset` 会恢复默认设备和矩阵路由，清除事件和告警，取消并移除已跟踪的操作，重置所有模拟设置，并将默认设备集合写入 SQLite。它只重置环境状态，不会清除 WebSocket 订阅。需要恢复到已知测试状态时，这是最快的方法：

```bash
curl -X POST http://localhost:3000/api/reset \
  -H "Content-Type: application/json" \
  -d '{}'
```

`POST /api/simulation/reset` 只重置延迟、失败和 legacy-error 模拟，不会恢复设备、路由、事件、告警或操作。

命名场景会先执行同样的完整环境重置，再应用场景变化。重置基线是可复现的，但 `slow-network` 的延迟会在配置范围内有意变化，`unstable-network` 的失败也会有意采用概率方式。应用场景同样会丢弃之前的临时状态和设备变更。

可用的场景名称：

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

后端没有自动修复逻辑。场景的作用是创建条件，供 Node-RED 观察和处理。

## HTTP API 约定

下面的所有 API URL 都相对于 `http://localhost:3000`。JSON 请求体需要使用 `Content-Type: application/json`。原始命令端点需要使用 `Content-Type: text/plain`。

所有正常的领域错误或中间件错误都使用以下结构：

```json
{
  "success": false,
  "error": {
    "code": "DEVICE_UNAVAILABLE",
    "message": "Device unavailable"
  }
}
```

HTTP 状态码和 `error.code` 共同标识失败原因。常见错误码包括：`DEVICE_NOT_FOUND`（`404`）、`DEVICE_UNAVAILABLE`（`503`）、`DEVICE_NOT_CONTROLLABLE`（`409`）、`INVALID_INPUT` 和 `INVALID_VOLUME` 等校验错误（`400`）、`UNAUTHORIZED`（`401`），以及启用失败模拟时的 `SIMULATED_503`。格式错误的 JSON 会返回 HTTP `400` 和 `INVALID_JSON`。

原始命令协议会有意返回 `ERR INVALID_COMMAND` 这类纯文本；legacy `POST /api/simulation/error` 的校验响应也保留其兼容性字符串。这些是 JSON 错误结构之外的例外。

离线设备仍然可以查询，但不能执行离线控制：

```bash
# 将 display-02 设为离线；该请求成功并返回完整设备对象。
curl -X POST http://localhost:3000/api/devices/display-02/online \
  -H "Content-Type: application/json" \
  -d '{"online":false}'

# 查询已知状态仍然可用，并返回 HTTP 200。
curl http://localhost:3000/api/devices/display-02

# 控制离线显示设备会返回 HTTP 503 DEVICE_UNAVAILABLE。
curl -i -X POST http://localhost:3000/api/devices/display-02/power \
  -H "Content-Type: application/json" \
  -d '{"power":true}'
```

## 完整端点表

`:id` 和 `:operationId` 是 URL 路径占位符。请将它们替换为 `display-01`、`op-1` 等实际值。

| 方法 | 端点 | 请求体 / 查询参数 | 响应 | 用途 |
| --- | --- | --- | --- | --- |
| `GET` | `/health` | 无 | `200` JSON：`{ status: "ok", service: "mock-wyrestorm", uptime: number }` | 存活检查；即使启用 API 鉴权也公开。 |
| `GET` | `/` | 无 | `200` HTML 文档 | 提供静态开发者/控制面板。 |
| `GET` | `/api/device/status` | 无；可选 `?delay=<ms>` | `200` JSON：`{ success: true, device: <display-01> }` | 查询 `display-01` 的 legacy 状态。 |
| `POST` | `/api/device/power` | `{ "power": boolean }` | `200` JSON：`{ success: true, power: boolean }` | 控制 `display-01` 的 legacy 电源。 |
| `POST` | `/api/device/input` | `{ "input": "HDMI1" }` | `200` JSON：`{ success: true, input: "HDMI1" }` | 控制 `display-01` 的 legacy HDMI 输入。 |
| `POST` | `/api/device/volume` | `{ "volume": 0..100 }` | `200` JSON：`{ success: true, volume: number }` | 控制 `display-01` 的 legacy 音量。 |
| `POST` | `/api/device/mute` | `{ "muted": boolean }` | `200` JSON：`{ success: true, muted: boolean }` | 控制 `display-01` 的 legacy 静音状态。 |
| `GET` | `/api/devices` | 无；可选 `?delay=<ms>` | `200` JSON：包含全部三个设备对象的数组 | 列出当前设备集合。 |
| `GET` | `/api/devices/:id` | 无；可选 `?delay=<ms>` | `200` JSON：一个设备对象 | 按 ID 查询显示设备或矩阵设备；离线状态仍可查询。 |
| `PATCH` | `/api/devices/:id` | 包含受支持字段的部分对象：`power`、`input`、`volume`、`muted`、`online`、`temperature`、`signal` | `200` JSON：更新后的设备对象 | 应用一个或多个经过校验的状态变更，并发出状态变化事件。 |
| `POST` | `/api/devices/:id/power` | `{ "power": boolean }` | `200` JSON：`{ success: true, device: <display> }` | 控制显示设备电源。 |
| `POST` | `/api/devices/:id/input` | `{ "input": "HDMI1" }` | `200` JSON：`{ success: true, device: <display> }` | 选择显示设备的 HDMI 输入。 |
| `POST` | `/api/devices/:id/volume` | `{ "volume": 0..100 }` | `200` JSON：`{ success: true, device: <display> }` | 设置显示设备音量。 |
| `POST` | `/api/devices/:id/mute` | `{ "muted": boolean }` | `200` JSON：`{ success: true, device: <display> }` | 设置显示设备静音状态。动态设备也提供该路由。 |
| `POST` | `/api/devices/:id/online` | `{ "online": boolean }` | `200` JSON：`{ success: true, device: <device> }` | 将任何已知设备标记为在线或离线。 |
| `POST` | `/api/devices/:id/reboot` | 无或 `{}` | `202` JSON：`{ success: true, operationId: "op-1", status: "pending" }` | 启动一个异步的 750 ms 重启操作。 |
| `POST` | `/api/devices/bulk` | `{ "deviceIds": ["display-01"], "command": { "power": true } }` | `200` JSON：`{ success: boolean, results: [{ deviceId, success, error? }] }` | 分别对每个请求的设备应用一条 patch 命令。部分失败会保留在每个设备的结果中。 |
| `GET` | `/api/matrix/routes` | 无 | `200` JSON：`{ input, output }` 路由对象数组 | 读取当前矩阵输出路由。 |
| `POST` | `/api/matrix/route` | `{ "input": "HDMI2", "output": "DISPLAY1" }` | `200` JSON：`{ success: true, route: { input, output } }` | 将输入路由到输出，并发出路由事件。 |
| `GET` | `/api/telemetry` | 无 | `200` JSON：显示设备的 `{ deviceId, temperature, signal, timestamp }` 数组 | 读取有界、缓慢漂移的显示设备遥测数据，并更新共享的显示指标。 |
| `GET` | `/api/data/json` | 无 | `200` JSON：`{ device, power, volume }` 记录数组 | 以 JSON 返回显示设备电源和音量，用于格式实验。 |
| `GET` | `/api/data/csv` | 无 | `200` `text/csv`：表头 `device,power,volume` 加显示设备行 | 以 CSV 返回相同的显示设备记录。 |
| `GET` | `/api/data/xml` | 无 | `200` `application/xml`：`<devices><device>...</device></devices>` | 以 XML 返回相同的显示设备记录。 |
| `GET` | `/api/data/text` | 无 | `200` `text/plain`：每个显示设备一行 `device: power=... volume=...` | 返回简单、便于阅读的纯文本记录。 |
| `GET` | `/api/events` | 可选 `page`、`limit`、`type`、`deviceId`；默认页码 `1`、默认每页 `20`、最大 `100` | `200` JSON：`{ data: [event], pagination: { page, limit, total, pages } }` | 读取按最新优先排列、支持筛选和分页的内存事件历史。 |
| `DELETE` | `/api/events` | 无 | `200` JSON：`{ success: true, deleted: number }` | 清除全部内存事件。 |
| `GET` | `/api/alerts` | 无 | `200` JSON：告警对象数组 | 读取高温、低信号和设备离线告警，以及它们当前的确认状态。已确认和条件已清除的记录会一直保存在内存中，直到重置。 |
| `POST` | `/api/alerts/:id/acknowledge` | 无或 `{}` | `200` JSON：已确认的告警对象 | 将一个已有告警标记为已确认。 |
| `GET` | `/api/operations/:operationId` | 无 | `200` JSON 操作对象：`{ operationId, deviceId, type, status, message?, timestamp }` | 轮询重启操作；状态为 `pending`、`completed` 或 `failed`。 |
| `POST` | `/api/command` | 纯文本命令行；`Content-Type: text/plain` | `200` 文本，例如 `OK VOLUME display-01 55`；无效命令返回 `400` 文本 `ERR ...` | 通过 HTTP 执行一条原始命令。 |
| `POST` | `/api/simulation/latency` | `{ "min": number, "max": number }` | `200` JSON：`{ success: true, simulation: <config> }` | 启用两个边界之间的随机全局延迟；`{ min: 0, max: 0 }` 会禁用延迟。 |
| `POST` | `/api/simulation/failure` | `{ "enabled": boolean, "statusCode": 400\|401\|404\|409\|429\|500\|503, "probability": 0..1 }` | `200` JSON：`{ success: true, simulation: <config> }` | 为 API 请求启用概率性失败。 |
| `POST` | `/api/simulation/error` | `{ "enabled": boolean }` | `200` JSON：`{ success: true, errorSimulation: boolean }` | legacy 兼容开关；启用时，legacy `/api/device/*` 调用会返回模拟的 `503`。 |
| `POST` | `/api/simulation/reset` | 无或 `{}` | `200` JSON：`{ success: true, simulation: <default config> }` | 只清除延迟、失败和 legacy-error 模拟。 |
| `POST` | `/api/simulation/scenario/:name` | 无或 `{}`；名称见上文 | `200` JSON：`{ success: true, scenario: "name" }` | 重置环境并应用命名条件；重置基线可复现，但网络延迟/失败行为仍按设计保持变化。 |
| `POST` | `/api/reset` | 无或 `{}` | `200` JSON：`{ success: true }` | 重置设备、路由、事件、告警、操作、定时器和模拟设置。 |

所有 API 请求都接受可选的 `?delay=<ms>` 查询参数，该参数由模拟中间件处理。它会增加一个上限为 30 秒的固定延迟；配置的全局延迟也可能叠加。恢复端点仍然可用，因此即使启用了失败模拟，也可以将其关闭。

## 设备控制和批量示例

为后续示例设置一次 `BASE`：

```bash
BASE=http://localhost:3000
```

读取健康状态、控制面板、legacy 状态和完整设备集合：

```bash
curl -sS "$BASE/health"
curl -sS "$BASE/"
curl -sS "$BASE/api/device/status"
curl -sS "$BASE/api/devices"
curl -sS "$BASE/api/devices/display-01"
```

使用 legacy 控制组：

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

使用动态设备控制和多属性 patch：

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

将设备设为离线、查询，然后恢复在线：

```bash
curl -sS -X POST "$BASE/api/devices/display-02/online" \
  -H "Content-Type: application/json" \
  -d '{"online":false}'

curl -sS "$BASE/api/devices/display-02"

curl -sS -X POST "$BASE/api/devices/display-02/online" \
  -H "Content-Type: application/json" \
  -d '{"online":true}'
```

对多个设备应用同一条命令。即使单个设备的结果失败，请求在 HTTP 层面仍然成功：

```bash
curl -sS -X POST "$BASE/api/devices/bulk" \
  -H "Content-Type: application/json" \
  -d '{"deviceIds":["display-01","display-02","matrix-01"],"command":{"power":true}}'
```

## 矩阵和遥测示例

读取默认路由，并修改一个输出：

```bash
curl -sS "$BASE/api/matrix/routes"

curl -sS -X POST "$BASE/api/matrix/route" \
  -H "Content-Type: application/json" \
  -d '{"input":"HDMI2","output":"DISPLAY1"}'

curl -sS "$BASE/api/matrix/routes"
```

读取遥测数据。每次响应都包含两条显示设备记录和一个数字时间戳：

```bash
curl -sS "$BASE/api/telemetry"
```

## 数据格式示例

同一组显示设备电源/音量记录提供四种格式：

```bash
curl -sS "$BASE/api/data/json"
curl -sS "$BASE/api/data/csv"
curl -sS "$BASE/api/data/xml"
curl -sS "$BASE/api/data/text"
```

典型输出结构如下：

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

实际 CSV 输出没有开头空格，并且包含末尾换行。XML 包含两条显示设备记录。

## 事件和告警示例

先触发一个状态事件，然后使用筛选和分页查询按最新优先排列的历史：

```bash
curl -sS -X POST "$BASE/api/device/power" \
  -H "Content-Type: application/json" \
  -d '{"power":false}'

curl -sS "$BASE/api/events?page=1&limit=20"
curl -sS "$BASE/api/events?type=POWER_CHANGED&page=1&limit=10"
curl -sS "$BASE/api/events?deviceId=display-01&page=1&limit=10"
```

事件响应结构如下：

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

清除内存中的事件历史：

```bash
curl -sS -X DELETE "$BASE/api/events"
```

设置高温后创建告警，列出告警并确认它。这里只使用 `jq` 提取生成的 ID：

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

温度高于 `70`、显示设备信号低于 `30` 或设备离线时会生成告警。当某个条件仍然处于活动状态时，不会重复创建相同条件的告警。

## 重启操作和轮询

重启请求会立即返回一个等待中的操作。异步的 750 ms 完成窗口结束后，轮询该操作资源：

```bash
REBOOT_RESPONSE="$(curl -sS -X POST "$BASE/api/devices/display-01/reboot" \
  -H "Content-Type: application/json" \
  -d '{}')"
OPERATION_ID="$(printf '%s' "$REBOOT_RESPONSE" | jq -r '.operationId')"

curl -sS "$BASE/api/operations/$OPERATION_ID"
sleep 1
curl -sS "$BASE/api/operations/$OPERATION_ID"
```

已完成的操作会报告 `status: "completed"`。如果设备离线，操作最终会报告 `status: "failed"` 和 `message: "Device is offline"`；如果在 legacy error 模拟启用时启动操作，也可能因 `Device unavailable` 失败。重置会移除等待中的操作并取消其定时器，因此完整重置后再轮询操作会返回 `OPERATION_NOT_FOUND`。

## 模拟和场景示例

配置随机延迟，并使用每个请求的固定延迟：

```bash
curl -sS -X POST "$BASE/api/simulation/latency" \
  -H "Content-Type: application/json" \
  -d '{"min":500,"max":3000}'

time curl -sS "$BASE/api/devices?delay=2000"
```

为每个符合条件的请求启用失败，观察结构化的 `503`，然后重置模拟：

```bash
curl -sS -X POST "$BASE/api/simulation/failure" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true,"statusCode":503,"probability":1}'

curl -i "$BASE/api/devices"

curl -sS -X POST "$BASE/api/simulation/reset" \
  -H "Content-Type: application/json" \
  -d '{}'
```

legacy error 开关只影响 `/api/device/*` 路由，以保留原始单设备兼容行为：

```bash
curl -sS -X POST "$BASE/api/simulation/error" \
  -H "Content-Type: application/json" \
  -d '{"enabled":true}'

curl -i "$BASE/api/device/status"

curl -sS -X POST "$BASE/api/simulation/error" \
  -H "Content-Type: application/json" \
  -d '{"enabled":false}'
```

应用一个场景。场景会先重置环境，然后应用其命名变化：

```bash
curl -sS -X POST "$BASE/api/simulation/scenario/unstable-network" \
  -H "Content-Type: application/json" \
  -d '{}'

# 配置的 503 失败概率为 0.5。
curl -sS "$BASE/api/devices"

# 完整重置会恢复正常状态并清除场景。
curl -sS -X POST "$BASE/api/reset" \
  -H "Content-Type: application/json" \
  -d '{}'
```

可用场景及其行为如下：

| 场景 | 初始重置后所处的条件 |
| --- | --- |
| `normal` | 仅使用默认状态。 |
| `meeting-room-start` | 关闭 `display-01`，将音量设为 `20`，并将 `HDMI2` 路由到 `DISPLAY1`。 |
| `device-offline` | 将 `display-02` 设为离线。 |
| `partial-failure` | 将 `display-02` 设为离线，以创建单设备失败场景。 |
| `overheating` | 将 `display-02` 的温度设为 `78`。 |
| `signal-loss` | 将 `display-02` 的信号设为 `20`。 |
| `slow-network` | 启用 `500` 到 `3000` ms 的随机延迟。 |
| `unstable-network` | 启用概率为 `0.5` 的 HTTP `503` 失败。 |
| `all-devices-off` | 关闭两个显示设备。 |

## 原始 HTTP 和 TCP 命令示例

原始 HTTP 命令端点接受一条以换行结尾的命令。支持的命令如下：

```text
POWER <device-id> ON|OFF
INPUT <device-id> HDMI1|HDMI2|HDMI3|HDMI4
VOLUME <device-id> <0-100>
ROUTE <HDMI input> <DISPLAY output>
STATUS <device-id>
```

通过 HTTP 发送文本命令。务必设置 `Content-Type: text/plain`：

```bash
printf 'VOLUME display-01 55\n' | curl -sS -X POST "$BASE/api/command" \
  -H "Content-Type: text/plain" \
  --data-binary @-

printf 'STATUS display-01\n' | curl -sS -X POST "$BASE/api/command" \
  -H "Content-Type: text/plain" \
  --data-binary @-
```

响应是纯文本，例如 `OK VOLUME display-01 55` 或 `OK STATUS display-01 {"id":"display-01",...}`。无效命令返回 HTTP `400` 和一行 `ERR ...`。

`localhost:9000` 上的 TCP 服务使用同一个解析器和状态。每条命令都必须以换行结尾；响应也以换行分隔，并保持请求顺序：

```bash
printf 'POWER display-01 OFF\nINPUT display-01 HDMI2\nSTATUS display-01\n' \
  | nc localhost 9000
```

同样的原始命令语法可以用于 Node-RED TCP 节点。TCP 没有 HTTP 请求头或 JSON 外层结构。

## WebSocket 事件流

连接到以下 WebSocket 客户端地址：

```text
ws://localhost:3000/ws/events
```

相关模拟事件发生时，服务器会广播 JSON 消息。标准化的事件类型包括：

- `DEVICE_STATE_CHANGED`：电源、输入、音量、静音以及通用设备属性发生变化。
- `DEVICE_ONLINE` 和 `DEVICE_OFFLINE`：连接状态发生变化。
- `ROUTE_CHANGED`：包含 `input` 和 `output` 字段。
- `TEMPERATURE_WARNING`：温度状态变化超过警告阈值时发送。
- `OPERATION_COMPLETED`：重启操作完成或失败时发送；请检查 `status` 和可选的 `message`。
- `SIMULATED_ERROR`：发生模拟失败时发送。

每条消息都包含事件 `timestamp`；在可用时还会保留 `deviceId`、`property`、`oldValue`、`newValue`、`operationId`、`status`、`code` 和 `message` 等有用元数据。WebSocket 流只提供实时消息，没有回放端点；需要查看历史时使用 `/api/events`。

一个浏览器或 Node-RED WebSocket 客户端可以观察状态变化，而另一个客户端通过控制面板、REST API 或 TCP 服务器触发该变化。

## Node-RED 实验建议

这个后端有意设计成刺激和观察环境，而不是自动化引擎。使用 Node-RED 来决定条件的含义、根据值分支、转换记录、重试失败、安排任务、编排操作、聚合结果和应用业务规则。

| Node-RED 概念 | 可用于实验的后端能力 |
| --- | --- |
| **Split** | 将 `/api/devices`、`/api/telemetry`、批量结果或分页事件的 `data` 数组拆分为每个设备/事件一条消息。 |
| **Switch** | 根据设备 `type`、`online`、`power`、遥测 `temperature`/`signal`、事件 `type`、告警 `severity`、操作 `status` 或 HTTP 状态进行分支。 |
| **Change** | 重命名字段、将设备 ID 移入 topic、设置请求头，或规范化 JSON/CSV/XML/纯文本端点返回的记录。 |
| **Sort** | 按温度、信号、严重程度、时间戳或设备 ID 排序 `/api/devices`、遥测记录、告警或事件页。 |
| **Join** | 将拆分后的设备、遥测记录、批量结果或事件页重新组装成聚合消息。 |
| **Batch** | 将设备 ID 或控制命令分组发送到 `/api/devices/bulk`，或在处理前批量收集遥测和事件记录。 |
| **Function** | 计算阈值、构造 patch 请求体、关联 `operationId`、解析原始命令文本，或在 Node-RED 中实现自定义策略，同时让编排逻辑留在 Node-RED。 |
| **Range** | 在传给 Switch 节点之前，将遥测值映射到显示、警告或严重等级。 |
| **Delay** | 轮询 `/api/operations/:operationId` 前等待，分散批量控制，或模拟设备离线/模拟失败后的恢复窗口。 |
| **Trigger** | 在重启开始或事件到达后发出后续轮询、超时分支、通知或重置请求。 |
| **Catch** | 捕获离线控制和 `/api/simulation/failure` 导致的 HTTP Request 失败，将 `DEVICE_UNAVAILABLE` 和 `SIMULATED_503` 路由到重试或降级处理。 |
| **Status** | 在流程状态中展示 HTTP 状态码、WebSocket 断开、TCP 错误、操作失败和当前设备在线状态。 |
| **Complete** | 在 Join 或通知下游之前，检测 HTTP 请求、TCP 写入或重启轮询分支是否完成。 |
| **JSON** | 解析 `/api/data/json`、REST 响应、WebSocket 消息以及原始 `STATUS` 响应中的 JSON 后缀；序列化控制请求体。 |
| **CSV** | 解析 `/api/data/csv`，然后拆分、排序或聚合显示设备行；比较 CSV 与对应 JSON 记录的解析结果。 |
| **XML** | 解析 `/api/data/xml`，比较 XML 提取与 JSON/CSV 的结果；使用 XML 节点选择设备 ID 和数值。 |
| **HTTP Request** | 调用健康检查、设备、矩阵、遥测、数据、事件、告警、操作、模拟、重置和命令端点。显式设置 `Content-Type`，启用鉴权时添加 `X-API-Key`。 |
| **WebSocket** | 使用 WebSocket 输入消费 `/ws/events`，然后根据标准化事件类型使用 Switch 节点和 Trigger 节点发起后续查询或控制。 |
| **TCP** | 使用 TCP 节点连接 `localhost:9000`，处理换行分隔的 `POWER`、`INPUT`、`VOLUME`、`ROUTE` 和 `STATUS` 命令，以及 `OK`/`ERR` 响应。 |
| **Context** | 在消息、流程或全局上下文中保存上一次设备快照、事件游标/页码、告警确认状态或 `operationId`。 |
| **Subflows** | 将“调用设备、分类响应、重试一次并报告状态”等可重复模式封装起来，而不把编排逻辑加入后端。 |
| **Link nodes** | 将设备控制分支连接到跨标签页共享的告警、日志或重置分支，而不让模拟 API 与某个流程布局耦合。 |
| **Template** | 将 JSON、CSV、XML 或纯文本响应渲染为便于阅读的消息、通知或调试输出。 |

可参考以下实验分组：

- `/api/devices`：用于 Split、Switch、Change、Sort、Join、Batch、Function 以及流程/全局上下文练习。
- `/api/telemetry`：用于 Range、Switch、Sort、Split、Join 和 Function 阈值练习。
- `/api/data/csv`、`/api/data/xml` 和 `/api/data/text`：用于 HTTP Request、CSV、XML、JSON、Template 和 Change 的解析对比。
- `/api/simulation/failure` 和 `/api/simulation/scenario/unstable-network`：用于 Catch、Delay、Trigger、重试分支和 Status 处理。
- `/api/devices/:id/reboot` 加 `/api/operations/:operationId`：用于 Delay、Trigger、Complete、轮询、超时以及成功/失败分支。
- `/ws/events`：用于 WebSocket 输入、Switch、Trigger、Status 和实时事件关联。
- `localhost:9000`：用于 TCP 节点、原始命令解析、有序响应和协议错误处理。
- 批量控制和事件分页：用于 Split、Batch、Join、Sort、聚合和基于上下文的分页。
- 根控制面板：用于产生外部状态变化，让 Node-RED 通过 REST、WebSocket 和后续遥测/事件读取进行观察。

条件、分支、转换、重试、调度、编排、聚合和自动化规则都留在 Node-RED 中。后端只暴露可控的模拟状态和可预测的刺激条件，以便重复测试这些实验。

## 快速冒烟测试

在另一个终端运行 `npm run dev` 或 `npm start` 后：

```bash
curl -sS http://localhost:3000/health
curl -sS http://localhost:3000/api/devices
curl -sS http://localhost:3000/api/matrix/routes
curl -sS http://localhost:3000/api/telemetry
printf 'STATUS display-01\n' | nc localhost 9000
```

在浏览器中打开 `http://localhost:3000` 查看控制面板。开始新的实验、需要恢复到可复现的默认状态时，使用 `POST /api/reset`。
