// Request and response shapes shared by the API and the web app. Kept apart
// from the Library entry point so the API never loads browser-only code.

/** Where the API is served, on the web app's own origin (ADR-0006). */
export const API_BASE_PATH = "/api/v1";

export { HealthResponse } from "./health";
