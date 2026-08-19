import type { AvInput, AvOutput, MatrixRoute } from "../models/types";

const defaultRoutes: MatrixRoute[] = [
  { input: "HDMI1", output: "DISPLAY1" },
  { input: "HDMI2", output: "DISPLAY2" },
  { input: "HDMI3", output: "DISPLAY3" },
  { input: "HDMI4", output: "DISPLAY4" },
];

let routes = new Map<AvOutput, MatrixRoute>();

function cloneRoute(route: MatrixRoute): MatrixRoute {
  return { ...route };
}

export function getRoutes(): MatrixRoute[] {
  return Array.from(routes.values(), cloneRoute);
}

export function getRoute(output: AvOutput): MatrixRoute | undefined {
  const route = routes.get(output);
  return route ? cloneRoute(route) : undefined;
}

export function replaceRoute(route: MatrixRoute): void {
  routes.set(route.output, cloneRoute(route));
}

export function resetRoutes(): void {
  routes = new Map(defaultRoutes.map((route) => [route.output, cloneRoute(route)]));
}

resetRoutes();

export type { AvInput, AvOutput, MatrixRoute };
