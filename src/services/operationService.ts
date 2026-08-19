import type { Operation } from "../models/types";
import { publishEvent } from "./eventBus";
import { DomainError } from "./deviceService";
import { getDevice } from "../state/devices";
import {
  addOperation,
  getOperation,
  nextOperationId,
  replaceOperation,
  trackOperationTimer,
  untrackOperationTimer,
} from "../state/operations";
import { getSimulation } from "../state/simulation";

export function startReboot(deviceId: string): Operation {
  if (!getDevice(deviceId)) {
    throw new DomainError(404, "DEVICE_NOT_FOUND", "Device not found");
  }

  const operation: Operation = {
    operationId: nextOperationId(),
    deviceId,
    type: "reboot",
    status: "pending",
    timestamp: Date.now(),
  };
  addOperation(operation);

  const timer = setTimeout(() => {
    untrackOperationTimer(operation.operationId);
    const device = getDevice(deviceId);
    const message = !device
      ? "Device not found"
      : !device.online
        ? "Device is offline"
        : getSimulation().legacyErrorEnabled
          ? "Device unavailable"
          : undefined;
    const completed = !message;
    const updated: Operation = {
      ...operation,
      status: completed ? "completed" : "failed",
      ...(message ? { message } : {}),
    };
    replaceOperation(updated);
    publishEvent({
      type: completed ? "REBOOT_COMPLETED" : "REBOOT_FAILED",
      deviceId,
      operationId: operation.operationId,
      status: updated.status,
      ...(message ? { message } : {}),
    });
  }, 750);

  trackOperationTimer(operation.operationId, timer);
  return { ...operation };
}

export { getOperation };
