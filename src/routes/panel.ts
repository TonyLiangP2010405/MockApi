import path from "node:path";
import { Router, type Request, type Response } from "express";

const panelFile = path.resolve(__dirname, "../../public/index.html");

export const panelRouter = Router();

panelRouter.get("/", (_req: Request, res: Response) => {
  res.sendFile(panelFile);
});
