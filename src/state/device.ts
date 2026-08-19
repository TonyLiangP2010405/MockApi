// Device state, persisted in SQLite (wyrestorm.db) so it survives restarts.
// To reset the device to defaults, just delete wyrestorm.db and restart.

import { getValue, setValue } from "../db";

export interface DeviceState {
  power: boolean;
  input: string;
  volume: number;
  muted: boolean;
}

export const VALID_INPUTS = ["HDMI1", "HDMI2", "HDMI3", "HDMI4"] as const;

const defaults: DeviceState = {
  power: true,
  input: "HDMI1",
  volume: 50,
  muted: false,
};

function loadState(): DeviceState {
  const raw = getValue("device");
  if (!raw) return { ...defaults };
  try {
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return { ...defaults };
  }
}

export const deviceState: DeviceState = loadState();

// Call after mutating deviceState to write it through to the database.
export function saveDeviceState(): void {
  setValue("device", JSON.stringify(deviceState));
}

import {
  getSimulation,
  resetSimulation,
  setLegacyErrorEnabled,
} from "./simulation";

// Compatibility view for legacy imports. The value is backed by the shared simulation store.
export const simulation = {
  get errorEnabled(): boolean {
    return getSimulation().legacyErrorEnabled;
  },
  set errorEnabled(enabled: boolean) {
    setLegacyErrorEnabled(enabled);
  },
};

export { getSimulation, resetSimulation };
