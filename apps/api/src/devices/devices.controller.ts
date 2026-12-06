import { DeviceParams, DEVICES_PATH, type DevicesResponse } from "@margin/core/api";
import { Controller, Delete, Get, HttpCode, HttpStatus, Inject, Req } from "@nestjs/common";
import { AuthService } from "../auth/auth.service";
import { parseInput, refused } from "../http";
import { DevicesService } from "./devices.service";

/** The parts of Fastify's request the Devices routes read. */
interface DevicesRequest {
  /** Path parameters, not yet validated. */
  params: unknown;
  headers: { authorization?: string | undefined };
}

@Controller(DEVICES_PATH.slice(1))
export class DevicesController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(DevicesService) private readonly devices: DevicesService,
  ) {}

  /** `GET /devices`: the Account's signed-in Devices. */
  @Get()
  async list(@Req() request: DevicesRequest): Promise<DevicesResponse> {
    const claims = await this.auth.signedIn(request.headers.authorization);
    return { devices: await this.devices.list(claims) };
  }

  /** `DELETE /devices/:id`: sign a Device of the Account out. */
  @Delete(":id")
  @HttpCode(HttpStatus.NO_CONTENT)
  async signOut(@Req() request: DevicesRequest): Promise<void> {
    const claims = await this.auth.signedIn(request.headers.authorization);
    const { id } = parseInput({ schema: DeviceParams, input: request.params });
    const outcome = await this.devices.signOut({ claims, deviceId: id });
    if (outcome.status === "not-found") {
      throw refused({ error: "not-found", status: HttpStatus.NOT_FOUND });
    }
  }
}
