import type { DisplayDevice, TelemetryRecord } from "../models/types";
import { logStateChange } from "../middleware/logging";
import { publishEvent } from "./eventBus";
import { evaluateAlerts } from "../state/alerts";
import { getDevices, onEnvironmentReset, replaceDevice, saveDevices } from "../state/devices";

interface TelemetryBaseline {
  temperature: number;
  signal: number;
  lastTemperature: number;
  lastSignal: number;
}

const phases = new Map<string, number>();
const baselines = new Map<string, TelemetryBaseline>();

onEnvironmentReset(() => {
  phases.clear();
  baselines.clear();
});

function phaseFor(deviceId: string): number {
  const existing = phases.get(deviceId);
  if (existing !== undefined) {
    return existing;
  }

  let hash = 0;
  for (const character of deviceId) {
    hash = (hash * 31 + character.charCodeAt(0)) % 628;
  }
  const phase = hash / 100;
  phases.set(deviceId, phase);
  return phase;
}

function clampPercentage(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function drift(base: number, phase: number, amplitude: number): number {
  const value = Math.round(base + Math.sin(Date.now() / 10000 + phase) * amplitude);
  return clampPercentage(value);
}

function getBaseline(device: DisplayDevice): TelemetryBaseline {
  const existing = baselines.get(device.id);
  if (
    existing
    && device.temperature === existing.lastTemperature
    && device.signal === existing.lastSignal
  ) {
    return existing;
  }

  const baseline: TelemetryBaseline = {
    temperature: clampPercentage(device.temperature),
    signal: clampPercentage(device.signal),
    lastTemperature: device.temperature,
    lastSignal: device.signal,
  };
  baselines.set(device.id, baseline);
  return baseline;
}

export function getTelemetry(): TelemetryRecord[] {
  const timestamp = Date.now();
  let changed = false;
  const records: TelemetryRecord[] = [];

  for (const device of getDevices()) {
    if (device.type !== "display") {
      continue;
    }

    const baseline = getBaseline(device);
    const temperature = drift(baseline.temperature, phaseFor(device.id), 2);
    const signal = drift(baseline.signal, phaseFor(device.id), 3);
    baseline.lastTemperature = temperature;
    baseline.lastSignal = signal;

    const updated: DisplayDevice = { ...device, temperature, signal };
    if (device.temperature !== temperature || device.signal !== signal) {
      replaceDevice(updated);
      changed = true;

      if (device.temperature !== temperature) {
        logStateChange(device.id, "temperature", device.temperature, temperature);
        publishEvent({
          type: "DEVICE_STATE_CHANGED",
          deviceId: device.id,
          property: "temperature",
          oldValue: device.temperature,
          newValue: temperature,
        });
      }
      if (device.signal !== signal) {
        logStateChange(device.id, "signal", device.signal, signal);
        publishEvent({
          type: "DEVICE_STATE_CHANGED",
          deviceId: device.id,
          property: "signal",
          oldValue: device.signal,
          newValue: signal,
        });
      }
    }
    evaluateAlerts(updated);
    records.push({ deviceId: device.id, temperature, signal, timestamp });
  }

  if (changed) {
    saveDevices();
  }
  return records;
}
