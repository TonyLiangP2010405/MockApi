import type { Alert, Device } from "../models/types";

const HIGH_TEMPERATURE_THRESHOLD = 70;
const LOW_SIGNAL_THRESHOLD = 30;

let alerts: Alert[] = [];
let alertSequence = 0;
const activeConditions = new Set<string>();

export function getAlerts(): Alert[] {
  return alerts.map((alert) => ({ ...alert }));
}

export function getAlert(id: string): Alert | undefined {
  const alert = alerts.find((candidate) => candidate.id === id);
  return alert ? { ...alert } : undefined;
}

export function addAlert(alert: Alert): void {
  alerts.push({ ...alert });
}

export function replaceAlert(alert: Alert): void {
  const index = alerts.findIndex((candidate) => candidate.id === alert.id);
  if (index === -1) {
    addAlert(alert);
    return;
  }
  alerts[index] = { ...alert };
}

function createAlert(
  type: Alert["type"],
  deviceId: string,
  message: string,
  severity: Alert["severity"],
): Alert {
  const key = `${type}:${deviceId}`;
  if (activeConditions.has(key)) {
    return alerts.find((alert) => `${alert.type}:${alert.deviceId}` === key) as Alert;
  }

  const alert: Alert = {
    id: `alert-${Date.now()}-${alertSequence++}`,
    severity,
    type,
    deviceId,
    message,
    acknowledged: false,
    timestamp: Date.now(),
  };
  activeConditions.add(key);
  addAlert(alert);
  return alert;
}

export function evaluateAlerts(device: Device): Alert[] {
  const conditions: Array<{
    type: Alert["type"];
    active: boolean;
    message: string;
    severity: Alert["severity"];
  }> = [
    {
      type: "HIGH_TEMPERATURE",
      active: device.temperature > HIGH_TEMPERATURE_THRESHOLD,
      message: "Display temperature is above threshold",
      severity: "warning",
    },
    {
      type: "LOW_SIGNAL",
      active: device.type === "display" && device.signal < LOW_SIGNAL_THRESHOLD,
      message: "Display signal is below threshold",
      severity: "warning",
    },
    {
      type: "DEVICE_OFFLINE",
      active: !device.online,
      message: "Device is offline",
      severity: "critical",
    },
  ];

  for (const condition of conditions) {
    const key = `${condition.type}:${device.id}`;
    if (condition.active) {
      createAlert(condition.type, device.id, condition.message, condition.severity);
    } else {
      activeConditions.delete(key);
    }
  }

  return getAlerts();
}

export function acknowledgeAlert(id: string): Alert {
  const alert = alerts.find((candidate) => candidate.id === id);
  if (!alert) {
    throw new Error("Alert not found");
  }
  alert.acknowledged = true;
  return { ...alert };
}

export function clearAlerts(): number {
  const deleted = alerts.length;
  alerts = [];
  activeConditions.clear();
  alertSequence = 0;
  return deleted;
}
