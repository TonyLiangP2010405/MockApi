import { Request, Response, Router } from "express";
import { getDevice } from "../state/devices";
import {
  DomainError,
  setInput,
  setMuted,
  setPower,
  setVolume,
} from "../services/deviceService";

export const deviceRouter = Router();

function requireLegacyDevice() {
  const device = getDevice("display-01");
  if (!device) {
    throw new DomainError(404, "DEVICE_NOT_FOUND", "Device not found");
  }
  return device;
}

deviceRouter.get("/status", (_req: Request, res: Response) => {
  res.json({ success: true, device: requireLegacyDevice() });
});

deviceRouter.post("/power", (req: Request, res: Response) => {
  const device = setPower("display-01", req.body?.power);
  res.json({ success: true, power: device.power });
});

deviceRouter.post("/input", (req: Request, res: Response) => {
  const device = setInput("display-01", req.body?.input);
  res.json({ success: true, input: device.input });
});

deviceRouter.post("/volume", (req: Request, res: Response) => {
  const device = setVolume("display-01", req.body?.volume);
  res.json({ success: true, volume: device.volume });
});

deviceRouter.post("/mute", (req: Request, res: Response) => {
  const device = setMuted("display-01", req.body?.muted);
  res.json({ success: true, muted: device.muted });
});
