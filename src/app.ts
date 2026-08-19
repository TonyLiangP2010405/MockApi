import express, { type ErrorRequestHandler, type Express, type NextFunction, type Request, type Response } from "express";
import { DomainError } from "./services/deviceService";
import { deviceRouter } from "./routes/device";
import { devicesRouter } from "./routes/devices";
import { alertsRouter } from "./routes/alerts";
import { eventsRouter } from "./routes/events";
import { operationsRouter } from "./routes/operations";
import { simulationRouter } from "./routes/simulation";
import { matrixRouter } from "./routes/matrix";
import { telemetryRouter } from "./routes/telemetry";
import { dataRouter } from "./routes/data";
import { commandsRouter } from "./routes/commands";
import { panelRouter } from "./routes/panel";
import { getDevice, resetEnvironment } from "./state/devices";
import { evaluateAlerts } from "./state/alerts";
import { onMockEvent } from "./services/eventBus";
import { optionalApiKey } from "./middleware/auth";
import { loggingMiddleware } from "./middleware/logging";
import { simulationMiddleware } from "./middleware/simulation";

let alertSubscriptionRegistered = false;

function registerAlertEvaluation(): void {
  if (alertSubscriptionRegistered) {
    return;
  }
  onMockEvent((event) => {
    if (
      !event.deviceId
      || !["DEVICE_STATE_CHANGED", "DEVICE_ONLINE", "DEVICE_OFFLINE"].includes(event.type)
    ) {
      return;
    }
    const device = getDevice(event.deviceId);
    if (device) {
      evaluateAlerts(device);
    }
  });
  alertSubscriptionRegistered = true;
}

export function createApp(): Express {
  registerAlertEvaluation();
  const app = express();

  app.use("/api", optionalApiKey);
  app.use("/api/command", express.text({ type: "*/*" }));

  app.use(express.json());
  app.use(express.text({ type: "text/plain" }));

  app.use(loggingMiddleware);

  app.use(panelRouter);

  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok", service: "mock-wyrestorm", uptime: process.uptime() });
  });

  app.use("/api", simulationMiddleware);
  app.use("/api/command", commandsRouter);
  app.post("/api/reset", (_req: Request, res: Response) => {
    resetEnvironment();
    res.json({ success: true });
  });

  app.use("/api/device", deviceRouter);
  app.use("/api/devices", devicesRouter);
  app.use("/api/events", eventsRouter);
  app.use("/api/alerts", alertsRouter);
  app.use("/api/operations", operationsRouter);
  app.use("/api/simulation", simulationRouter);
  app.use("/api/matrix", matrixRouter);
  app.use("/api/telemetry", telemetryRouter);
  app.use("/api/data", dataRouter);

  const jsonParseErrorHandler: ErrorRequestHandler = (err, _req, res, next) => {
    if (err?.type === "entity.parse.failed") {
      res.status(400).json({
        success: false,
        error: {
          code: "INVALID_JSON",
          message: "Request body must be valid JSON",
        },
      });
      return;
    }
    next(err);
  };

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof DomainError) {
      res.status(err.statusCode).json({
        success: false,
        error: { code: err.code, message: err.message },
      });
      return;
    }
    res.status(500).json({
      success: false,
      error: { code: "INTERNAL_ERROR", message: "Internal server error" },
    });
  };

  app.use(jsonParseErrorHandler);
  app.use(errorHandler);
  return app;
}
