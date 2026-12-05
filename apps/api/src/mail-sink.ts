import { EmailAddress } from "@margin/core/api";
import {
  Controller,
  Get,
  Inject,
  Module,
  NotFoundException,
  Query,
  type DynamicModule,
} from "@nestjs/common";
import type { Mailer } from "./mail";

// Test-only: local runs and CI. Nothing on the Vercel path (src/vercel.ts)
// imports this file, so production bundles don't contain it; a test checks.

/** Where the mail sink answers, below the API's base path. */
export const MAIL_SINK_PATH = "test/sign-in-links";

/** The last sign-in link sent to each address, instead of sending email. */
export interface MailSink {
  lastLink(to: EmailAddress): string | undefined;
}

const SINK = Symbol("MailSink");

@Controller(MAIL_SINK_PATH)
class MailSinkController {
  constructor(@Inject(SINK) private readonly sink: MailSink) {}

  /** `GET test/sign-in-links?email=`: `{ link }`, or 404 when none was sent. */
  @Get()
  last(@Query("email") email: unknown): { link: string } {
    const address = EmailAddress.safeParse(email);
    const link = address.success ? this.sink.lastLink(address.data) : undefined;
    if (link === undefined) throw new NotFoundException();
    return { link };
  }
}

/**
 * A Mailer that records instead of sending, the sink it records in, and a
 * module that serves the sink to tests over HTTP.
 */
export function mailSink(): { mailer: Mailer; sink: MailSink; module: DynamicModule } {
  const links = new Map<EmailAddress, string>();
  const sink: MailSink = { lastLink: (to) => links.get(to) };
  @Module({})
  class MailSinkModule {}
  return {
    mailer: {
      sendSignInLink: ({ to, link }) => {
        links.set(to, link);
        return Promise.resolve();
      },
    },
    sink,
    module: {
      module: MailSinkModule,
      controllers: [MailSinkController],
      providers: [{ provide: SINK, useValue: sink }],
    },
  };
}
