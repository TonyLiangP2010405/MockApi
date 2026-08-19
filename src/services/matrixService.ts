import type { AvInput, AvOutput, MatrixRoute } from "../models/types";
import { VALID_INPUTS, VALID_OUTPUTS } from "../models/types";
import { getRoute as getStateRoute, getRoutes as getStateRoutes, replaceRoute } from "../state/matrix";
import { logStateChange } from "../middleware/logging";
import { publishEvent } from "./eventBus";
import { DomainError } from "./deviceService";

const INVALID_ROUTE_MESSAGE = "Input and output must use supported matrix names";

export function getRoutes(): MatrixRoute[] {
  return getStateRoutes();
}

export function setRoute(input: string, output: string): MatrixRoute {
  if (
    !VALID_INPUTS.includes(input as AvInput)
    || !VALID_OUTPUTS.includes(output as AvOutput)
  ) {
    throw new DomainError(400, "INVALID_ROUTE", INVALID_ROUTE_MESSAGE);
  }

  const route: MatrixRoute = {
    input: input as AvInput,
    output: output as AvOutput,
  };
  const previous = getStateRoute(route.output);
  replaceRoute(route);
  publishEvent({
    type: "ROUTE_CHANGED",
    property: "route",
    oldValue: previous,
    newValue: route,
  });
  logStateChange("matrix-01", "route", previous, route);
  return { ...route };
}
