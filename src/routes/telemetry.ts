import { Request, Response, Router } from "express";
import { getTelemetry } from "../services/telemetryService";

export const telemetryRouter = Router();

telemetryRouter.get("/", (_req: Request, res: Response) => {
  res.json(getTelemetry());
});
