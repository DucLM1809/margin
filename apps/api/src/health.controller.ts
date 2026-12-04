import type { HealthResponse } from "@margin/core/api";
import { Controller, Get, Inject, ServiceUnavailableException } from "@nestjs/common";
import { Database } from "./database";

@Controller("health")
export class HealthController {
  constructor(@Inject(Database) private readonly database: Database) {}

  @Get()
  async health(): Promise<HealthResponse> {
    if (await this.database.isReachable()) return { status: "ok" };
    throw new ServiceUnavailableException({ status: "unavailable" } satisfies HealthResponse);
  }
}
