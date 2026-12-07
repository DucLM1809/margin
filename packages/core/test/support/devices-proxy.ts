import type { IncomingMessage } from "node:http";
import type { Plugin, ViteUserConfig } from "vitest/config";

/** Vite's proxy table. */
type ProxyTable = NonNullable<NonNullable<ViteUserConfig["server"]>["proxy"]>;

// Two Libraries in one test page are two Devices only if each keeps its own
// session: the refresh cookie is per origin, so each Device reaches the API
// at its own path, /devices/<id>/api/v1, and its cookie is scoped there. A
// Device can also be taken offline: its requests then fail as on a lost
// network; or given a failing API: its requests are answered with a 503. Used by vitest.config.ts; Libraries open through test/support/devices.ts.

/** A Device's own path to the API: everything after it is the API's own path. */
const DEVICE_PREFIX = /^\/devices\/([\w-]+)(?=\/api\/)/;

/** Where a test takes a Device offline or brings it back: POST. */
const NETWORK_SWITCH = /^\/__test\/devices\/([\w-]+)\/network\/(online|offline|failing)$/;

/** The Device a request came from, by its original path. */
function deviceOf(
  request: IncomingMessage & { originalUrl?: string | undefined },
): string | undefined {
  return DEVICE_PREFIX.exec(request.originalUrl ?? request.url ?? "")?.[1];
}

/** The proxy from each Device's path to the API at `target`, its cookies kept to that path. */
export function devicesProxy(target: string): ProxyTable {
  return {
    [DEVICE_PREFIX.source]: {
      target,
      rewrite: (path) => path.replace(DEVICE_PREFIX, ""),
      configure(proxy) {
        proxy.on("proxyRes", (response, request) => {
          const device = deviceOf(request);
          const cookies = response.headers["set-cookie"];
          if (device === undefined || cookies === undefined) return;
          response.headers["set-cookie"] = cookies.map((cookie) =>
            cookie.replace(/;\s*Path=\//i, `; Path=/devices/${device}/`),
          );
        });
      },
    },
  };
}

/** Lets a test take a Device's network away, or have its API fail, and give it back. */
export function devicesNetwork(): Plugin {
  const offline = new Set<string>();
  const failing = new Set<string>();
  return {
    name: "margin-test-devices-network",
    configureServer(server) {
      // Added before Vite's own middleware, so it answers before the proxy.
      // eslint-disable-next-line @typescript-eslint/max-params -- Connect's middleware signature.
      server.middlewares.use((request, response, next) => {
        const toggle = NETWORK_SWITCH.exec(request.url ?? "");
        if (toggle && request.method === "POST") {
          const [, device = "", state] = toggle;
          offline.delete(device);
          failing.delete(device);
          if (state === "offline") offline.add(device);
          if (state === "failing") failing.add(device);
          response.statusCode = 204;
          response.end();
          return;
        }
        const device = deviceOf(request);
        if (device !== undefined && offline.has(device)) {
          request.socket.destroy();
          return;
        }
        if (device !== undefined && failing.has(device)) {
          response.statusCode = 503;
          response.end();
          return;
        }
        next();
      });
    },
  };
}
