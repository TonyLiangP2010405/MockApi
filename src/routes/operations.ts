import { Request, Response, Router } from "express";
import { DomainError } from "../services/deviceService";
import { getOperation } from "../services/operationService";

export const operationsRouter = Router();

operationsRouter.get("/:operationId", (req: Request, res: Response) => {
  const operation = getOperation(req.params.operationId);
  if (!operation) {
    throw new DomainError(404, "OPERATION_NOT_FOUND", "Operation not found");
  }
  res.json(operation);
});
