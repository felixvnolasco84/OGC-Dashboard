import { preloadOnIntent } from "./background-preload";

type RoutePreloader = {
  pattern: RegExp;
  preload: () => Promise<unknown>;
};

const routePreloaders: RoutePreloader[] = [];

export function registerRoutePreloader(pattern: RegExp, preload: () => Promise<unknown>): void {
  routePreloaders.push({ pattern, preload });
}

export function preloadRoute(pathname: string): void {
  const cleanPath = pathname.split("?")[0]?.split("#")[0] ?? pathname;
  const entry = routePreloaders.find((item) => item.pattern.test(cleanPath));
  if (!entry) return;
  preloadOnIntent(entry.preload);
}
