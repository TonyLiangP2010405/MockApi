import { Request, Response, Router } from "express";
import type { EventType } from "../models/types";
import { DomainError } from "../services/deviceService";
import { clearEvents, queryEvents } from "../state/events";

export const eventsRouter = Router();

function parsePositiveInteger(value: unknown, fallback: number, name: string): number {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    throw new DomainError(400, "INVALID_PAGINATION", `${name} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new DomainError(400, "INVALID_PAGINATION", `${name} must be a positive integer`);
  }
  return parsed;
}

eventsRouter.get("/", (req: Request, res: Response) => {
  const page = parsePositiveInteger(req.query.page, 1, "page");
  const limit = Math.min(parsePositiveInteger(req.query.limit, 20, "limit"), 100);
  const type = typeof req.query.type === "string" ? req.query.type as EventType : undefined;
  const deviceId = typeof req.query.deviceId === "string" ? req.query.deviceId : undefined;
  res.json(queryEvents({ page, limit, type, deviceId }));
});

eventsRouter.delete("/", (_req: Request, res: Response) => {
  res.json({ success: true, deleted: clearEvents() });
});
