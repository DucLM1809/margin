import { ACCOUNT_PATH } from "@margin/core/api";
import { Controller, Delete, HttpCode, HttpStatus, Inject, Req, Res } from "@nestjs/common";
import { refused } from "../http";
import { AuthService } from "./auth.service";
import { clearRefreshCookie } from "./refresh-cookie";

/** The parts of Fastify's request the Account routes read. */
interface AccountRequest {
  headers: { authorization?: string | undefined };
}

/** The part of Fastify's reply the Account routes write: headers. */
interface AccountReply {
  header(name: string, value: string): unknown;
}

@Controller(ACCOUNT_PATH.slice(1))
export class AccountController {
  constructor(@Inject(AuthService) private readonly auth: AuthService) {}

  /**
   * `DELETE /account`: erase the Account of the access token's Device and sign
   * out every one of its Devices. The browser asking forgets its refresh cookie.
   */
  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  async delete(
    @Req() request: AccountRequest,
    @Res({ passthrough: true }) reply: AccountReply,
  ): Promise<void> {
    const claims = await this.auth.authorize(request.headers.authorization);
    if (!claims) throw refused({ error: "unauthorized", status: HttpStatus.UNAUTHORIZED });
    await this.auth.deleteAccount(claims.accountId);
    reply.header("set-cookie", clearRefreshCookie());
  }
}
