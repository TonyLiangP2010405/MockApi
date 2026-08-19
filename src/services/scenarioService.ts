import { DomainError, patchDevice, setOnline, setPower } from "./deviceService";
import { setRoute } from "./matrixService";
import { resetEnvironment } from "../state/devices";
import { setFailure, setLatency } from "../state/simulation";

const scenarioNames = new Set([
  "meeting-room-start",
  "device-offline",
  "overheating",
  "signal-loss",
  "partial-failure",
  "slow-network",
  "unstable-network",
  "all-devices-off",
  "normal",
]);

export function applyScenario(name: string): string {
  if (!scenarioNames.has(name)) {
    throw new DomainError(404, "SCENARIO_NOT_FOUND", "Scenario not found");
  }

  resetEnvironment();

  switch (name) {
    case "meeting-room-start":
      setPower("display-01", false);
      patchDevice("display-01", { volume: 20 });
      setRoute("HDMI2", "DISPLAY1");
      break;
    case "device-offline":
      setOnline("display-02", false);
      break;
    case "overheating":
      patchDevice("display-02", { temperature: 78 });
      break;
    case "signal-loss":
      patchDevice("display-02", { signal: 20 });
      break;
    case "partial-failure":
      setOnline("display-02", false);
      break;
    case "slow-network":
      setLatency(500, 3000);
      break;
    case "unstable-network":
      setFailure({ enabled: true, statusCode: 503, probability: 0.5 });
      break;
    case "all-devices-off":
      setPower("display-01", false);
      setPower("display-02", false);
      break;
    case "normal":
      break;
  }

  return name;
}
