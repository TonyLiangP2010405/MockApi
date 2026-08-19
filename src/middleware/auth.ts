import type { NextFunction, Request, Response } from "express";

export function optionalApiKey(req: Request, res: Response, next: NextFunction): void {
  if (process.env.API_AUTH_ENABLED !== "true") {
    next();
    return;
  }

  const expected = process.env.API_KEY || "node-red-demo-key";
  if (req.header("X-API-Key") !== expected) {
    res.status(401).json({
      success: false,
      error: {
        code: "UNAUTHORIZED",
        message: "Missing or invalid API key",
      },
    });
    return;
  }

  next();
}
