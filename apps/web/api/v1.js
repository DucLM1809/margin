// The API (apps/api) as a Vercel Function on the web app's own origin, so
// its cookies are first-party (ADR-0006). vercel.json sends /api/v1/* here;
// the API sees the original path and routes it.
export { default } from "@margin/api/vercel";
