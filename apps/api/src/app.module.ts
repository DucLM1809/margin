import { Module, type DynamicModule } from "@nestjs/common";
import { Database } from "./database";
import type { Env } from "./env";
import { HealthController } from "./health.controller";

@Module({})
export class AppModule {
  static register(env: Env): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController],
      providers: [{ provide: Database, useFactory: () => new Database(env) }],
    };
  }
}
