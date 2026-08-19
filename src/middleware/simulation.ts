import type { NextFunction, Request, Response } from "express";
import { getSimulation } from "../state/simulation";
import { DomainError } from "../services/deviceService";
import { publishEvent } from "../services/eventBus";

const recoveryPaths = new Set([
  "/reset",
  "/simulation/reset",
  "/simulation/latency",
  "/simulation/failure",
]);

function requestedDelay(req: Request): number {
  const raw = req.query.delay;
  if (raw === undefined) {
    return 0;
  }
  if (typeof raw !== "string" || !/^\d+$/.test(raw)) {
    throw new DomainError(400, "INVALID_DELAY", "delay must be a non-negative integer in milliseconds");
  }

  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed)) {
    throw new DomainError(400, "INVALID_DELAY", "delay must be a safe integer in milliseconds");
  }
  return Math.min(parsed, 30000);
}

export function selectLatencyDelay(min: number, max: number, randomValue: number): number {
  const boundedRandom = Number.isFinite(randomValue)
    ? Math.min(1, Math.max(0, randomValue))
    : 0;
  const selected = min + (max - min) * boundedRandom;
  return Math.min(max, Math.max(min, selected));
}

function globalDelay(config: ReturnType<typeof getSimulation>): number {
  if (!config.latency.enabled || config.latency.max <= 0) {
    return 0;
  }
  return selectLatencyDelay(config.latency.min, config.latency.max, Math.random());
}

function isLegacyDevicePath(path: string): boolean {
  return path === "/device" || path.startsWith("/device/");
}

function simulatedFailure(
  config: ReturnType<typeof getSimulation>,
  req: Request,
): { statusCode: number; code: string; message: string } | undefined {
  const globalFailure = config.failure.enabled && Math.random() < config.failure.probability;
  const legacyFailure = config.legacyErrorEnabled && isLegacyDevicePath(req.path);
  if (!globalFailure && !legacyFailure) {
    return undefined;
  }

  const statusCode = legacyFailure && !globalFailure ? 503 : config.failure.statusCode;
  return {
    statusCode,
    code: `SIMULATED_${statusCode}`,
    message: `Simulated failure with status ${statusCode}`,
  };
}

export function simulationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const requestDelay = requestedDelay(req);
  if (recoveryPaths.has(req.path)) {
    next();
    return;
  }

  const config = getSimulation();
  const delayMs = requestDelay + globalDelay(config);
  const continueRequest = (): void => {
    const failure = simulatedFailure(config, req);
    if (!failure) {
      next();
      return;
    }

    publishEvent({
      type: "SIMULATED_ERROR",
      code: failure.code,
      message: failure.message,
    });
    res.status(failure.statusCode).json({
      success: false,
      error: {
        code: failure.code,
        message: failure.message,
      },
    });
  };

  if (delayMs > 0) {
    setTimeout(continueRequest, delayMs);
    return;
  }
  continueRequest();
}
