import { Request, Response, Router } from "express";
import {
  getSimulation,
  resetSimulation,
  setFailure,
  setLatency,
  setLegacyErrorEnabled,
} from "../state/simulation";
import { applyScenario } from "../services/scenarioService";

export const simulationRouter = Router();

simulationRouter.post("/latency", (req: Request, res: Response) => {
  res.json({ success: true, simulation: setLatency(req.body?.min, req.body?.max) });
});

simulationRouter.post("/failure", (req: Request, res: Response) => {
  res.json({ success: true, simulation: setFailure(req.body ?? {}) });
});

simulationRouter.post("/reset", (_req: Request, res: Response) => {
  resetSimulation();
  res.json({ success: true, simulation: getSimulation() });
});

simulationRouter.post("/error", (req: Request, res: Response) => {
  const { enabled } = req.body ?? {};
  if (typeof enabled !== "boolean") {
    res.status(400).json({ success: false, error: '"enabled" must be a boolean (true/false)' });
    return;
  }
  setLegacyErrorEnabled(enabled);
  res.json({ success: true, errorSimulation: enabled });
});

simulationRouter.post("/scenario/:name", (req: Request, res: Response) => {
  res.json({ success: true, scenario: applyScenario(req.params.name) });
});
