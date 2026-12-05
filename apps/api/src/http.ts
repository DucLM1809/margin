import type { ApiError } from "@margin/core/api";
import { BadRequestException, HttpException, type HttpStatus } from "@nestjs/common";
import type { z } from "zod";

/** `input` (a request's body or query) parsed with `schema`, or a 400. */
export function parseInput<Schema extends z.ZodType>({
  schema,
  input,
}: {
  schema: Schema;
  input: unknown;
}): z.infer<Schema> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new BadRequestException();
  return parsed.data;
}

/** A refusal answered with its reason in the body. */
export function refused({ error, status }: ApiError & { status: HttpStatus }): HttpException {
  return new HttpException({ error } satisfies ApiError, status);
}
