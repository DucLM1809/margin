import { z } from "zod";

/** The process environment, before it is parsed. */
export type EnvSource = Readonly<Record<string, string | undefined>>;

const PostgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

/** What the API needs from its environment. */
export const Env = z.object({ DATABASE_URL: PostgresUrl });
export type Env = z.infer<typeof Env>;

/** A standalone API server (local runs and tests) also needs a port. */
export const ServerEnv = Env.extend({
  PORT: z.coerce.number().int().min(0).max(65_535).default(3000),
});
export type ServerEnv = z.infer<typeof ServerEnv>;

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
