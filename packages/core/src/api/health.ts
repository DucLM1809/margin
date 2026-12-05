import { z } from "zod";

/**
 * `GET /api/v1/health`: `ok` (200) when the API can reach its database,
 * `unavailable` (503) when it can't.
 */
export const HealthResponse = z.object({ status: z.enum(["ok", "unavailable"]) });
export type HealthResponse = z.infer<typeof HealthResponse>;
