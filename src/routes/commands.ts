import { Request, Response, Router } from "express";
import { executeCommand } from "../services/commandService";

export const commandsRouter = Router();

commandsRouter.post("/", async (req: Request, res: Response) => {
  res.set("Content-Type", "text/plain; charset=utf-8");
  if (typeof req.body !== "string" || req.is("text/plain") !== "text/plain") {
    res.status(400).send("ERR INVALID_COMMAND");
    return;
  }

  const result = await executeCommand(req.body);
  res.status(result.ok ? 200 : 400).send(result.text);
});
