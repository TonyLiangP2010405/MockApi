import { Request, Response, Router } from "express";
import { DomainError } from "../services/deviceService";
import { acknowledgeAlert, getAlert, getAlerts } from "../state/alerts";

export const alertsRouter = Router();

alertsRouter.get("/", (_req: Request, res: Response) => {
  res.json(getAlerts());
});

alertsRouter.post("/:alertId/acknowledge", (req: Request, res: Response) => {
  if (!getAlert(req.params.alertId)) {
    throw new DomainError(404, "ALERT_NOT_FOUND", "Alert not found");
  }
  res.json(acknowledgeAlert(req.params.alertId));
});
