import {
  AUTH_PATHS,
  MagicLinkRequest,
  VerifyRequest,
  type ApiError,
  type MagicLinkResponse,
  type SessionResponse,
} from "@margin/core/api";
import {
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import type { z } from "zod";
import { AuthService, type Session } from "./auth.service";
import { clearRefreshCookie, refreshTokenIn, setRefreshCookie } from "./refresh-cookie";

/** The parts of Fastify's request the auth routes read. */
interface AuthRequest {
  ip: string;
  /** Parsed JSON, not yet validated. */
  body: unknown;
  headers: { cookie?: string | undefined };
}

/** The part of Fastify's reply the auth routes write: headers. */
interface AuthReply {
  header(name: string, value: string): unknown;
}

/** `body` parsed with `schema`, or a 400. */
function parseBody<Schema extends z.ZodType>({
  schema,
  body,
}: {
  schema: Schema;
  body: unknown;
}): z.infer<Schema> {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new BadRequestException();
  return parsed.data;
}

function refused({ error, status }: ApiError & { status: HttpStatus }): HttpException {
  return new HttpException({ error } satisfies ApiError, status);
}

/** Paths below the auth controller's own (`/auth`). */
const route = (path: string) => path.replace(/^\/auth\//, "");

@Controller("auth")
export class AuthController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  @Post(route(AUTH_PATHS.magicLink))
  @HttpCode(HttpStatus.ACCEPTED)
  async magicLink(@Body() body: unknown, @Req() request: AuthRequest): Promise<MagicLinkResponse> {
    const { email } = parseBody({ schema: MagicLinkRequest, body });
    const outcome = await this.auth.sendLink({ email, ip: request.ip });
    if (outcome.status === "rate-limited") {
      throw refused({ error: "rate-limited", status: HttpStatus.TOO_MANY_REQUESTS });
    }
    return { status: "sent" };
  }

  @Post(route(AUTH_PATHS.verify))
  @HttpCode(HttpStatus.OK)
  async verify(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: AuthReply,
  ): Promise<SessionResponse> {
    const { token, device } = parseBody({ schema: VerifyRequest, body: request.body });
    const replacing = refreshTokenIn(request.headers.cookie);
    const outcome = await this.auth.signIn({
      token,
      device,
      ...(replacing === undefined ? {} : { replacing }),
    });
    if (outcome.status === "link-not-valid") {
      throw refused({ error: "link-not-valid", status: HttpStatus.UNAUTHORIZED });
    }
    return handOver({ session: outcome.session, reply });
  }

  @Post(route(AUTH_PATHS.refresh))
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: AuthReply,
  ): Promise<SessionResponse> {
    const token = refreshTokenIn(request.headers.cookie);
    const outcome = token === undefined ? null : await this.auth.refresh(token);
    if (outcome?.status !== "refreshed") {
      reply.header("set-cookie", clearRefreshCookie());
      throw refused({ error: "signed-out", status: HttpStatus.UNAUTHORIZED });
    }
    return handOver({ session: outcome.session, reply });
  }

  @Post(route(AUTH_PATHS.logout))
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) reply: AuthReply,
  ): Promise<void> {
    const token = refreshTokenIn(request.headers.cookie);
    if (token !== undefined) await this.auth.signOut(token);
    reply.header("set-cookie", clearRefreshCookie());
  }
}

/** The session for the response body, its refresh token set in the cookie. */
function handOver({ session, reply }: { session: Session; reply: AuthReply }): SessionResponse {
  const { refreshToken, ...body } = session;
  reply.header("set-cookie", setRefreshCookie(refreshToken));
  return body;
}
