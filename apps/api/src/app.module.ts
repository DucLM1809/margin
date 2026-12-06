import { Module, type DynamicModule } from "@nestjs/common";
import { AccountController } from "./auth/account.controller";
import { AuthController } from "./auth/auth.controller";
import { AUTH_CONTEXT, AuthService, type AuthContext } from "./auth/auth.service";
import { Database } from "./database";
import { DevicesController } from "./devices/devices.controller";
import { DevicesService } from "./devices/devices.service";
import { HealthController } from "./health.controller";
import { SyncController } from "./sync/sync.controller";
import { SyncService } from "./sync/sync.service";

/** What the API is made of: its environment, its email and its clock. */
export type AppContext = AuthContext & {
  /** More modules, such as the test-only mail sink. */
  modules?: DynamicModule[];
};

@Module({})
export class AppModule {
  static register({ modules = [], ...context }: AppContext): DynamicModule {
    return {
      module: AppModule,
      imports: modules,
      controllers: [
        HealthController,
        AuthController,
        AccountController,
        SyncController,
        DevicesController,
      ],
      providers: [
        { provide: Database, useFactory: () => new Database(context.env) },
        { provide: AUTH_CONTEXT, useValue: context },
        AuthService,
        SyncService,
        DevicesService,
      ],
    };
  }
}
