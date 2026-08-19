import { Request, Response, Router } from "express";
import { getDevice, getDevices } from "../state/devices";
import {
  bulkControl,
  DomainError,
  patchDevice,
  setInput,
  setMuted,
  setOnline,
  setPower,
  setVolume,
} from "../services/deviceService";
import { startReboot } from "../services/operationService";

export const devicesRouter = Router();

function requireDevice(deviceId: string) {
  const device = getDevice(deviceId);
  if (!device) {
    throw new DomainError(404, "DEVICE_NOT_FOUND", "Device not found");
  }
  return device;
}

devicesRouter.get("/", (_req: Request, res: Response) => {
  res.json(getDevices());
});

devicesRouter.post("/bulk", (req: Request, res: Response) => {
  const { deviceIds, command } = req.body ?? {};
  if (!Array.isArray(deviceIds) || !deviceIds.every((id) => typeof id === "string")) {
    throw new DomainError(400, "INVALID_DEVICE_IDS", "deviceIds must be an array of strings");
  }
  if (!command || typeof command !== "object" || Array.isArray(command)) {
    throw new DomainError(400, "INVALID_COMMAND", "command must be an object");
  }
  const results = bulkControl(deviceIds, command as Record<string, unknown>);
  res.json({ success: results.every((result) => result.success), results });
});

devicesRouter.get("/:deviceId", (req: Request, res: Response) => {
  res.json(requireDevice(req.params.deviceId));
});

devicesRouter.patch("/:deviceId", (req: Request, res: Response) => {
  res.json(patchDevice(req.params.deviceId, req.body));
});

devicesRouter.post("/:deviceId/reboot", (req: Request, res: Response) => {
  const operation = startReboot(req.params.deviceId);
  res.status(202).json({ success: true, operationId: operation.operationId, status: operation.status });
});

devicesRouter.post("/:deviceId/power", (req: Request, res: Response) => {
  res.json({ success: true, device: setPower(req.params.deviceId, req.body?.power) });
});

devicesRouter.post("/:deviceId/input", (req: Request, res: Response) => {
  res.json({ success: true, device: setInput(req.params.deviceId, req.body?.input) });
});

devicesRouter.post("/:deviceId/volume", (req: Request, res: Response) => {
  res.json({ success: true, device: setVolume(req.params.deviceId, req.body?.volume) });
});

devicesRouter.post("/:deviceId/mute", (req: Request, res: Response) => {
  res.json({ success: true, device: setMuted(req.params.deviceId, req.body?.muted) });
});

devicesRouter.post("/:deviceId/online", (req: Request, res: Response) => {
  res.json({ success: true, device: setOnline(req.params.deviceId, req.body?.online) });
});
