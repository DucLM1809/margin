import assert from "node:assert/strict";
import { createServer } from "node:http";

const REPLACED = /\/assets\/(?:index|pdf-engine)-[\w-]+\.js/;

export interface DeployedSite {
  url: string;
  /** The new version's service worker is answered only once `released`. */
  deploy: (released?: Promise<void>) => void;
  close: () => Promise<void>;
}

/** A real server, as Playwright can't route the browser's request for an updated service worker. */
export async function serveDeployedSite(from: string): Promise<DeployedSite> {
  const NEW = "-deployed";
  let deployed = false;
  let workerReleased = Promise.resolve();
  const server = createServer((request, response) => {
    void (async () => {
      const path = request.url ?? "/";
      const isNew = path.includes(NEW);
      if (path.startsWith("/api/")) return response.writeHead(503).end();
      if (REPLACED.test(path) && isNew !== deployed) return response.writeHead(404).end();
      if (path === "/sw.js") await workerReleased;
      const file = await fetch(new URL(path.replace(NEW, ""), from));
      const type = file.headers.get("content-type") ?? "application/octet-stream";
      const policy = file.headers.get("content-security-policy");
      if (policy) response.setHeader("content-security-policy", policy);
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
  const address = server.address();
  assert(address !== null && typeof address === "object");
  return {
    url: `http://localhost:${address.port}`,
    deploy: (released = Promise.resolve()) => {
      deployed = true;
      workerReleased = released;
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
