export const VALID_INPUTS = ["HDMI1", "HDMI2", "HDMI3", "HDMI4"] as const;
export type AvInput = (typeof VALID_INPUTS)[number];

export const VALID_OUTPUTS = ["DISPLAY1", "DISPLAY2", "DISPLAY3", "DISPLAY4"] as const;
export type AvOutput = (typeof VALID_OUTPUTS)[number];

export type DeviceType = "display" | "matrix";

export interface BaseDevice {
  id: string;
  name: string;
  type: DeviceType;
  online: boolean;
  temperature: number;
}

export interface DisplayDevice extends BaseDevice {
  type: "display";
  power: boolean;
  input: AvInput;
  volume: number;
  muted: boolean;
  signal: number;
}

export interface MatrixDevice extends BaseDevice {
  type: "matrix";
}

export type Device = DisplayDevice | MatrixDevice;

export interface MatrixRoute {
  input: AvInput;
  output: AvOutput;
}

export interface TelemetryRecord {
  deviceId: string;
  temperature: number;
  signal: number;
  timestamp: number;
}

export type EventType =
  | "POWER_CHANGED"
  | "VOLUME_CHANGED"
  | "INPUT_CHANGED"
  | "MUTE_CHANGED"
  | "ROUTE_CHANGED"
  | "DEVICE_ONLINE"
  | "DEVICE_OFFLINE"
  | "DEVICE_STATE_CHANGED"
  | "SIMULATED_ERROR"
  | "REBOOT_COMPLETED"
  | "REBOOT_FAILED";

export interface NewEvent {
  type: EventType;
  deviceId?: string;
  property?: string;
  oldValue?: unknown;
  newValue?: unknown;
  code?: string;
  message?: string;
  operationId?: string;
  status?: OperationStatus;
}

export interface MockEvent extends NewEvent {
  id: string;
  timestamp: number;
}

export interface Alert {
  id: string;
  severity: "warning" | "critical";
  type: "HIGH_TEMPERATURE" | "DEVICE_OFFLINE" | "LOW_SIGNAL";
  deviceId: string;
  message: string;
  acknowledged: boolean;
  timestamp: number;
}

export type OperationStatus = "pending" | "completed" | "failed";

export interface Operation {
  operationId: string;
  deviceId: string;
  type: "reboot";
  status: OperationStatus;
  message?: string;
  timestamp: number;
}

export interface SimulationConfig {
  latency: { enabled: boolean; min: number; max: number };
  failure: { enabled: boolean; statusCode: number; probability: number };
  legacyErrorEnabled: boolean;
}
