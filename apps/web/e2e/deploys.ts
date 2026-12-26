import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

/** The app's own script and the PDF engine: the files a deploy replaces under new names. */
const REPLACED = /\/assets\/(?:index|pdf-engine)-([\w-]+)\.js/;

/** A site serving Margin's build that can deploy a new version of it, dropping the files it replaces. */
export interface DeployedSite {
  url: string;
  /** Serve a new version from now on: its own app script and PDF engine, the old ones gone. */
  deploy: () => void;
  close: () => Promise<void>;
}

/**
 * Serve the build at `from` on an origin of its own. A real server, as
 * Playwright can't route the browser's request for an updated service worker.
 */
export async function serveDeployedSite(from: string): Promise<DeployedSite> {
  const NEW = "-deployed";
  let deployed = false;
  const server = createServer((request, response) => {
    void (async () => {
      const path = request.url ?? "/";
      const isNew = path.includes(NEW);
      if (path.startsWith("/api/")) return response.writeHead(503).end();
      if (REPLACED.test(path) && isNew !== deployed) return response.writeHead(404).end();
      const file = await fetch(new URL(path.replace(NEW, ""), from));
      const type = file.headers.get("content-type") ?? "application/octet-stream";
      response.writeHead(file.status, { "content-type": type, "cache-control": "no-cache" });
      if (!deployed || !/html|javascript/.test(type)) {
        return response.end(Buffer.from(await file.arrayBuffer()));
      }
      const text = (await file.text())
        .replace(/((?:index|pdf-engine)-[\w-]+)\.js/g, `$1${NEW}.js`)
        // The precache fetches index.html again only when its revision changes.
        .replace(/(url:"index\.html",revision:")/, "$1new-");
      return response.end(text);
    })().catch(() => response.writeHead(502).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "localhost", resolve));
  const address: string | AddressInfo | null = server.address();
  assert(address !== null && typeof address === "object");
  return {
    url: `http://localhost:${address.port}`,
    deploy: () => {
      deployed = true;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
