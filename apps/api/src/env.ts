import { z } from "zod";

/** The process environment, before it is parsed. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

const PostgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** What the API needs from its environment. */
export const Env = z.object({
  DATABASE_URL: PostgresUrl,
  /** Signs access tokens. */
  AUTH_SECRET: z.string().min(32),
  /** The web app's origin, where sign-in links open. */
  APP_URL: z.url({ protocol: /^https?$/ }).transform((url) => url.replace(/\/+$/, "")),
  /** How many sign-in links one address may be sent in an hour. */
  MAGIC_LINKS_PER_ADDRESS: z.coerce.number().int().positive().default(5),
  /** How many sign-in links one IP address may ask for in an hour. */
  MAGIC_LINKS_PER_IP: z.coerce.number().int().positive().default(20),
});
export type Env = z.infer<typeof Env>;

/** A standalone API server (local runs and tests) also needs a port. */
export const ServerEnv = Env.extend({
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
});
export type ServerEnv = z.infer<typeof ServerEnv>;

/** Deployed on Vercel, the API sends its email through Resend. */
export const DeployedEnv = Env.extend({
  RESEND_API_KEY: z.string().min(1),
  /** The sender of sign-in emails, such as "Margin <sign-in@example.com>". */
  MAIL_FROM: z.string().min(3),
});
export type DeployedEnv = z.infer<typeof DeployedEnv>;

/**
 * Parse `source` with `schema`, or throw naming the variables that are
 * missing or invalid. Values are never repeated: they can be secrets.
 */
export function parseEnv<Schema extends z.ZodType>({
  schema,
  source,
}: {
  schema: Schema;
  source: EnvSource;
}): z.infer<Schema> {
  const result = schema.safeParse(source);
  if (result.success) return result.data;
  const names = [...new Set(result.error.issues.map((issue) => issue.path.join(".")))];
  throw new Error(`The API can't start: ${names.join(", ")} missing or invalid.`);
}

/**
 * The web app's origin on Vercel when APP_URL isn't set: the production
 * domain for production, the deployment's own URL for a preview, so a link
 * opens where it was asked for.
 */
export function vercelAppUrl(source: EnvSource): string | undefined {
  const host =
    source["VERCEL_ENV"] === "production"
      ? source["VERCEL_PROJECT_PRODUCTION_URL"]
      : source["VERCEL_URL"];
  return host ? `https://${host}` : undefined;
}
