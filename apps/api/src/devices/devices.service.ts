import { DeviceId, DeviceKind, type AccountDevice } from "@margin/core/api";
import { Inject, Injectable } from "@nestjs/common";
import type { AccessClaims } from "../auth/access-token";
import { AUTH_CONTEXT, type AuthContext } from "../auth/auth.service";
import type { Clock } from "../clock";
import { Database } from "../database";
import { revokeDevice } from "../sync/change-log";

/** How signing out another Device went. */
export type DeviceSignOutOutcome = { status: "signed-out" } | { status: "not-found" };

/** An Account's signed-in Devices, as its Devices see and manage them. */
@Injectable()
export class DevicesService {
  private readonly clock: Clock;

  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(AUTH_CONTEXT) { clock }: AuthContext,
  ) {
    this.clock = clock;
  }

  /**
   * The Account's signed-in Devices: the one asking first, then the one that
   * synced most recently, then those that never have, the newest first.
   */
  async list(claims: AccessClaims): Promise<AccountDevice[]> {
    const rows = await this.database
      .forAccount({ accountId: claims.accountId, tombstones: "hidden" })
      .device.findMany({ where: { revokedAt: null } });
    const isThis = (row: (typeof rows)[number]) => Number(row.id === claims.deviceId);
    const syncedAt = (row: (typeof rows)[number]) => row.lastSyncedAt?.getTime() ?? -1;
    return rows
      .sort(
        (a, b) =>
          isThis(b) - isThis(a) ||
          syncedAt(b) - syncedAt(a) ||
          b.createdAt.getTime() - a.createdAt.getTime(),
      )
      .map((row): AccountDevice => ({
        id: DeviceId.parse(row.id),
        name: row.name,
        // Stored from a DeviceDescription; an unknown kind reads as a computer.
        kind: DeviceKind.catch("computer").parse(row.kind),
        lastSyncedAt: row.lastSyncedAt?.getTime() ?? null,
        thisDevice: row.id === claims.deviceId,
      }));
  }

  /**
   * Sign a Device of the Account out for good: its tokens stop working, so
   * it learns on its next request, and the Books it held are no longer on
   * it. Not found when the Account has no such Device signed in.
   */
  async signOut({
    claims,
    deviceId,
  }: {
    claims: AccessClaims;
    deviceId: DeviceId;
  }): Promise<DeviceSignOutOutcome> {
    const now = this.clock.now();
    const { accountId } = claims;
    const db = this.database.forAccount({ accountId, tombstones: "hidden" });
    return db.$transaction(async (tx) => {
      const device = await tx.device.findFirst({
        where: { id: deviceId, revokedAt: null },
        select: { id: true },
      });
      if (!device) return { status: "not-found" };
      await revokeDevice({ tx, accountId, deviceId, now });
      return { status: "signed-out" };
    });
  }
}
