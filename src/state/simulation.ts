import type { SimulationConfig } from "../models/types";
import { DomainError } from "../services/deviceService";

const allowedFailureCodes = new Set([400, 401, 404, 409, 429, 500, 503]);

const defaultSimulation: SimulationConfig = {
  latency: { enabled: false, min: 0, max: 0 },
  failure: { enabled: false, statusCode: 503, probability: 0 },
  legacyErrorEnabled: false,
};

let simulation: SimulationConfig = cloneSimulation(defaultSimulation);

function cloneSimulation(config: SimulationConfig): SimulationConfig {
  return {
    latency: { ...config.latency },
    failure: { ...config.failure },
    legacyErrorEnabled: config.legacyErrorEnabled,
  };
}

export function getSimulation(): SimulationConfig {
  return cloneSimulation(simulation);
}

export function setLatency(min: number, max: number): SimulationConfig {
  if (!Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min) {
    throw new DomainError(400, "INVALID_LATENCY", "latency requires min >= 0 and max >= min");
  }

  simulation = {
    ...simulation,
    latency: { enabled: max > 0 || min > 0, min, max },
  };
  return getSimulation();
}

export function setFailure(config: {
  enabled: boolean;
  statusCode: number;
  probability: number;
}): SimulationConfig {
  if (typeof config.enabled !== "boolean") {
    throw new DomainError(400, "INVALID_FAILURE", "enabled must be a boolean");
  }
  if (!allowedFailureCodes.has(config.statusCode)) {
    throw new DomainError(400, "INVALID_STATUS_CODE", "Unsupported simulated status code");
  }
  if (!Number.isFinite(config.probability) || config.probability < 0 || config.probability > 1) {
    throw new DomainError(400, "INVALID_PROBABILITY", "probability must be between 0 and 1");
  }

  simulation = {
    ...simulation,
    failure: { ...config },
  };
  return getSimulation();
}

export function setLegacyErrorEnabled(enabled: boolean): SimulationConfig {
  if (typeof enabled !== "boolean") {
    throw new DomainError(400, "INVALID_LEGACY_ERROR", "enabled must be a boolean");
  }
  simulation = { ...simulation, legacyErrorEnabled: enabled };
  return getSimulation();
}

export function resetSimulation(): void {
  simulation = cloneSimulation(defaultSimulation);
}
