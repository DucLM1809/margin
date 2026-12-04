import type { IncomingMessage, ServerResponse } from "node:http";
import { startApi } from "./app";

type Handler = (request: IncomingMessage, response: ServerResponse) => void;

let handler: Promise<Handler> | undefined;

async function start(): Promise<Handler> {
  const app = await startApi(process.env);
  await app.init();
  const fastify = app.getHttpAdapter().getInstance();
  await fastify.ready();
  return (request, response) => fastify.server.emit("request", request, response);
}

/**
 * The API as a Vercel Function: one Nest app per function instance, started
 * on the first request. Without a valid environment it never starts, and
 * every request fails.
 */
export default async function vercelHandler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  // A failed start is forgotten, so the next request tries again.
  handler ??= start().catch((error: unknown) => {
    handler = undefined;
    throw error;
  });
  (await handler)(request, response);
}
