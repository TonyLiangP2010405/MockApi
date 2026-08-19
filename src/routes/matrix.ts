import { Request, Response, Router } from "express";
import { getRoutes, setRoute } from "../services/matrixService";

export const matrixRouter = Router();

matrixRouter.get("/routes", (_req: Request, res: Response) => {
  res.json(getRoutes());
});

matrixRouter.post("/route", (req: Request, res: Response) => {
  const route = setRoute(req.body?.input, req.body?.output);
  res.json({ success: true, route });
});
