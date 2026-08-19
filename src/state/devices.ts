import { getValue, setValue } from "../db";
import type { Device, DisplayDevice } from "../models/types";
import { clearAlerts } from "./alerts";
import { clearEvents } from "./events";
import { resetRoutes } from "./matrix";
import { resetOperations } from "./operations";
import { resetSimulation } from "./simulation";

const defaultDevices: Device[] = [
  {
    id: "display-01",
    name: "Meeting Room Display",
    type: "display",
    power: true,
    input: "HDMI1",
    volume: 40,
    muted: false,
    online: true,
    temperature: 42,
    signal: 95,
  },
  {
    id: "display-02",
    name: "Lobby Display",
    type: "display",
    power: false,
    input: "HDMI2",
    volume: 30,
    muted: false,
    online: true,
    temperature: 38,
    signal: 90,
  },
  {
    id: "matrix-01",
    name: "Main Matrix",
    type: "matrix",
    online: true,
    temperature: 45,
  },
];

function cloneDevice(device: Device): Device {
  return { ...device };
}

function parseObject(raw: string | undefined): Record<string, unknown> | undefined {
  if (!raw) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Keep defaults when persisted state is not valid JSON.
  }
  return undefined;
}

function createDefaultDevices(): Device[] {
  return defaultDevices.map(cloneDevice);
}

function loadCompleteDevices(): Device[] {
  const defaults = createDefaultDevices();
  const raw = getValue("devices");
  if (!raw) {
    return defaults;
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return defaults;
    }

    return defaults.map((defaultDevice) => {
      const saved = parsed.find((candidate) => {
        if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
          return false;
        }
        return (candidate as { id?: unknown }).id === defaultDevice.id;
      });
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
        return defaultDevice;
      }
      return {
        ...defaultDevice,
        ...(saved as Record<string, unknown>),
        id: defaultDevice.id,
        type: defaultDevice.type,
      } as Device;
    });
  } catch {
    // Keep defaults when the complete collection is not valid JSON.
    return defaults;
  }
}

function overlayLegacyDisplayState(display: DisplayDevice): DisplayDevice {
  const saved = parseObject(getValue("device"));
  if (!saved) {
    return display;
  }
  return { ...display, ...saved, id: display.id, type: display.type } as DisplayDevice;
}

let devices = new Map<string, Device>();
const environmentResetHooks = new Set<() => void>();

export function onEnvironmentReset(hook: () => void): () => void {
  environmentResetHooks.add(hook);
  return () => environmentResetHooks.delete(hook);
}

function initializeDevices(): void {
  const loadedDevices = loadCompleteDevices();
  devices = new Map(loadedDevices.map((device) => [device.id, device]));
  const display = devices.get("display-01");
  if (display?.type === "display") {
    devices.set("display-01", overlayLegacyDisplayState(display));
  }
}

export function getDevices(): Device[] {
  return Array.from(devices.values(), cloneDevice);
}

export function getDevice(id: string): Device | undefined {
  const device = devices.get(id);
  return device ? cloneDevice(device) : undefined;
}

export function replaceDevice(device: Device): void {
  devices.set(device.id, cloneDevice(device));
}

export function saveDevices(): void {
  setValue("devices", JSON.stringify(getDevices()));

  const display = devices.get("display-01");
  if (!display || display.type !== "display") {
    return;
  }
  setValue(
    "device",
    JSON.stringify({
      power: display.power,
      input: display.input,
      volume: display.volume,
      muted: display.muted,
      online: display.online,
      temperature: display.temperature,
      signal: display.signal,
    }),
  );
}

export function resetEnvironment(): void {
  resetRoutes();
  clearEvents();
  clearAlerts();
  resetOperations();
  resetSimulation();
  devices = new Map(createDefaultDevices().map((device) => [device.id, device]));
  for (const hook of environmentResetHooks) {
    hook();
  }
  saveDevices();
}

initializeDevices();

export { defaultDevices };
