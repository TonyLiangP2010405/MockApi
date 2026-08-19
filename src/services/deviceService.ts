import type { AvInput, Device, DisplayDevice } from "../models/types";
import { publishEvent } from "./eventBus";
import { logStateChange } from "../middleware/logging";
import { getDevice, replaceDevice, saveDevices } from "../state/devices";
import { VALID_INPUTS } from "../models/types";

export class DomainError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export interface BulkResult {
  deviceId: string;
  success: boolean;
  error?: { code: string; message: string };
}

const displayProperties = new Set(["power", "input", "volume", "muted"]);
const supportedProperties = new Set([
  "power",
  "input",
  "volume",
  "muted",
  "online",
  "temperature",
  "signal",
]);

function requireDevice(deviceId: string): Device {
  const device = getDevice(deviceId);
  if (!device) {
    throw new DomainError(404, "DEVICE_NOT_FOUND", "Device not found");
  }
  return device;
}

function requireDisplay(deviceId: string): DisplayDevice {
  const device = requireDevice(deviceId);
  if (device.type !== "display") {
    throw new DomainError(409, "DEVICE_NOT_CONTROLLABLE", "Device is not controllable");
  }
  if (!device.online) {
    throw new DomainError(503, "DEVICE_UNAVAILABLE", "Device unavailable");
  }
  return device;
}

function replaceAndSave(device: Device): void {
  replaceDevice(device);
  saveDevices();
}

function validateBoolean(value: unknown, code: string, property: string): asserts value is boolean {
  if (typeof value !== "boolean") {
    throw new DomainError(400, code, `${property} must be a boolean`);
  }
}

function validateVolume(value: unknown): asserts value is number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 100) {
    throw new DomainError(400, "INVALID_VOLUME", "volume must be an integer between 0 and 100");
  }
}

function validateInput(value: unknown): asserts value is AvInput {
  if (typeof value !== "string" || !VALID_INPUTS.includes(value as AvInput)) {
    throw new DomainError(400, "INVALID_INPUT", `input must be one of ${VALID_INPUTS.join(", ")}`);
  }
}

function validatePercentage(value: unknown, property: "temperature" | "signal"): asserts value is number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new DomainError(400, `INVALID_${property.toUpperCase()}`, `${property} must be a finite number between 0 and 100`);
  }
}

export function setPower(deviceId: string, power: boolean): DisplayDevice {
  validateBoolean(power, "INVALID_POWER", "power");
  const device = requireDisplay(deviceId);
  if (device.power === power) {
    return device;
  }

  const updated = { ...device, power };
  replaceAndSave(updated);
  publishEvent({
    type: "POWER_CHANGED",
    deviceId,
    property: "power",
    oldValue: device.power,
    newValue: power,
  });
  logStateChange(deviceId, "power", device.power, power);
  return updated;
}

export function setInput(deviceId: string, input: AvInput): DisplayDevice {
  validateInput(input);
  const device = requireDisplay(deviceId);
  if (device.input === input) {
    return device;
  }

  const updated = { ...device, input };
  replaceAndSave(updated);
  publishEvent({
    type: "INPUT_CHANGED",
    deviceId,
    property: "input",
    oldValue: device.input,
    newValue: input,
  });
  logStateChange(deviceId, "input", device.input, input);
  return updated;
}

export function setVolume(deviceId: string, volume: number): DisplayDevice {
  validateVolume(volume);
  const device = requireDisplay(deviceId);
  if (device.volume === volume) {
    return device;
  }

  const updated = { ...device, volume };
  replaceAndSave(updated);
  publishEvent({
    type: "VOLUME_CHANGED",
    deviceId,
    property: "volume",
    oldValue: device.volume,
    newValue: volume,
  });
  logStateChange(deviceId, "volume", device.volume, volume);
  return updated;
}

export function setMuted(deviceId: string, muted: boolean): DisplayDevice {
  validateBoolean(muted, "INVALID_MUTED", "muted");
  const device = requireDisplay(deviceId);
  if (device.muted === muted) {
    return device;
  }

  const updated = { ...device, muted };
  replaceAndSave(updated);
  publishEvent({
    type: "MUTE_CHANGED",
    deviceId,
    property: "muted",
    oldValue: device.muted,
    newValue: muted,
  });
  logStateChange(deviceId, "muted", device.muted, muted);
  return updated;
}

export function setOnline(deviceId: string, online: boolean): Device {
  validateBoolean(online, "INVALID_ONLINE", "online");
  const device = requireDevice(deviceId);
  if (device.online === online) {
    return device;
  }

  const updated = { ...device, online };
  replaceAndSave(updated);
  publishEvent({
    type: online ? "DEVICE_ONLINE" : "DEVICE_OFFLINE",
    deviceId,
    property: "online",
    oldValue: device.online,
    newValue: online,
  });
  logStateChange(deviceId, "online", device.online, online);
  return updated;
}

export function patchDevice(deviceId: string, patch: Record<string, unknown>): Device {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new DomainError(400, "INVALID_PATCH", "Patch must be an object");
  }

  const keys = Object.keys(patch);
  for (const property of keys) {
    if (!supportedProperties.has(property)) {
      throw new DomainError(400, "INVALID_PROPERTY", `Unsupported device property: ${property}`);
    }
  }

  if ("power" in patch) validateBoolean(patch.power, "INVALID_POWER", "power");
  if ("input" in patch) validateInput(patch.input);
  if ("volume" in patch) validateVolume(patch.volume);
  if ("muted" in patch) validateBoolean(patch.muted, "INVALID_MUTED", "muted");
  if ("online" in patch) validateBoolean(patch.online, "INVALID_ONLINE", "online");
  if ("temperature" in patch) validatePercentage(patch.temperature, "temperature");
  if ("signal" in patch) validatePercentage(patch.signal, "signal");

  const current = requireDevice(deviceId);
  if ("signal" in patch && current.type !== "display") {
    throw new DomainError(400, "INVALID_PROPERTY", "signal is only supported for display devices");
  }
  if (!current.online && keys.some((property) => property !== "online")) {
    throw new DomainError(503, "DEVICE_UNAVAILABLE", "Device unavailable");
  }
  if (keys.some((property) => displayProperties.has(property)) && current.type !== "display") {
    throw new DomainError(409, "DEVICE_NOT_CONTROLLABLE", "Device is not controllable");
  }

  const updated = { ...current, ...patch } as Device;
  const changedProperties = keys.filter((property) => current[property as keyof Device] !== updated[property as keyof Device]);
  if (changedProperties.length === 0) {
    return current;
  }

  replaceAndSave(updated);
  for (const property of changedProperties) {
    publishEvent({
      type: "DEVICE_STATE_CHANGED",
      deviceId,
      property,
      oldValue: current[property as keyof Device],
      newValue: updated[property as keyof Device],
    });
    logStateChange(
      deviceId,
      property,
      current[property as keyof Device],
      updated[property as keyof Device],
    );
  }
  return updated;
}

export function bulkControl(deviceIds: string[], command: Record<string, unknown>): BulkResult[] {
  return deviceIds.map((deviceId) => {
    try {
      patchDevice(deviceId, command);
      return { deviceId, success: true };
    } catch (error) {
      if (error instanceof DomainError) {
        return {
          deviceId,
          success: false,
          error: { code: error.code, message: error.message },
        };
      }
      return {
        deviceId,
        success: false,
        error: { code: "INTERNAL_ERROR", message: "Internal server error" },
      };
    }
  });
}
