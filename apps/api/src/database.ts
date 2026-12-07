import { Logger, type OnModuleDestroy } from "@nestjs/common";
import { PrismaPg } from "@prisma/adapter-pg";
import { accountScope, type AccountScope } from "./account-scope";
import type { Env } from "./env";
import { PrismaClient } from "./generated/prisma/client";

/** The API's Postgres, through Prisma. */
export class Database implements OnModuleDestroy {
  readonly #client: PrismaClient;
  readonly #logger = new Logger(Database.name);

  constructor(env: Env) {
    this.#client = new PrismaClient({
      adapter: new PrismaPg({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5_000 }),
    });
  }

  /** Whether a query reaches the database now. */
  async isReachable(): Promise<boolean> {
    try {
      await this.#client.$queryRaw`SELECT 1`;
      return true;
    } catch (error) {
      this.#logger.error({ message: "database unreachable", error });
      return false;
    }
  }

  /**
   * The unscoped client, for sign-in only: it finds the Account from an
   * address or a token, before there is an Account to scope to; and for
   * deleting an Account, which isn't a row an Account owns. Everything else
   * goes through `forAccount`.
   */
  forSignIn(): PrismaClient {
    return this.#client;
  }

  /** A client whose every model query is scoped to one Account. */
  forAccount(scope: AccountScope) {
    return this.#client.$extends(accountScope(scope));
  }

  async onModuleDestroy(): Promise<void> {
    await this.#client.$disconnect();
  }
}
