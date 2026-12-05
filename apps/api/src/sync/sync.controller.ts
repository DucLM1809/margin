import {
  PullQuery,
  PushRequest,
  SYNC_PATH,
  type PullResponse,
  type PushResponse,
} from "@margin/core/api";
import { Controller, Get, HttpCode, HttpStatus, Inject, Post, Req } from "@nestjs/common";
import type { VerifiedClaims } from "../auth/access-token";
import { AuthService } from "../auth/auth.service";
import { parseInput, refused } from "../http";
import { SyncService } from "./sync.service";

/** The parts of Fastify's request the sync routes read. */
interface SyncRequest {
  /** Parsed JSON, not yet validated. */
  body: unknown;
  /** Parsed query string, not yet validated. */
  query: unknown;
  headers: { authorization?: string | undefined };
}

@Controller(SYNC_PATH.slice(1))
export class SyncController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SyncService) private readonly sync: SyncService,
  ) {}

  /** `POST /sync`: store a Device's changes, all of them or none. */
  @Post()
  @HttpCode(HttpStatus.OK)
  async push(@Req() request: SyncRequest): Promise<PushResponse> {
    const claims = await this.signedIn(request);
    const body = parseInput({ schema: PushRequest, input: request.body });
    const outcome = await this.sync.push({ claims, request: body });
    if (outcome.status === "conflict") {
      throw refused({ error: "conflict", status: HttpStatus.CONFLICT });
    }
    return outcome.response;
  }

  /** `GET /sync?since=`: the Account's changes after the cursor, a page at a time. */
  @Get()
  async pull(@Req() request: SyncRequest): Promise<PullResponse> {
    const claims = await this.signedIn(request);
    const query = parseInput({ schema: PullQuery, input: request.query });
    return this.sync.pull({ claims, query });
  }

  /** Who the request's access token speaks for, or a 401. */
  private async signedIn(request: SyncRequest): Promise<VerifiedClaims> {
    const claims = await this.auth.authorize(request.headers.authorization);
    if (!claims) throw refused({ error: "unauthorized", status: HttpStatus.UNAUTHORIZED });
    return claims;
  }
}
