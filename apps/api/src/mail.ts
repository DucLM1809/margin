import type { EmailAddress } from "@margin/core/api";
import { Logger } from "@nestjs/common";

/** A sign-in email: who it goes to and the link it carries. */
export interface SignInMail {
  to: EmailAddress;
  link: string;
}

/** Sends the API's email. */
export interface Mailer {
  sendSignInLink(mail: SignInMail): Promise<void>;
}

const RESEND_EMAILS = "https://api.resend.com/emails";

/** Email through Resend (Vercel Marketplace), inside the request. */
export function resendMailer({ apiKey, from }: { apiKey: string; from: string }): Mailer {
  const logger = new Logger("Mail");
  return {
    async sendSignInLink({ to, link }) {
      const response = await fetch(RESEND_EMAILS, {
        method: "POST",
        headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
        body: JSON.stringify({
          from,
          to: [to],
          subject: "Your link to sign in to Margin",
          text: signInText(link),
          html: signInHtml(link),
        }),
      });
      if (!response.ok) {
        // Not the address or the link: neither belongs in a log.
        logger.error({ message: "Resend refused a sign-in email", status: response.status });
        throw new Error(`Resend answered ${response.status}`);
      }
    },
  };
}

function signInText(link: string): string {
  return [
    "Open this link to sign in to Margin on the device where you asked for it:",
    "",
    link,
    "",
    "It works once, for 15 minutes. If you didn't ask to sign in, you can ignore this email.",
  ].join("\n");
}

function signInHtml(link: string): string {
  const href = escapeHtml(link);
  return [
    "<p>Open this link to sign in to Margin on the device where you asked for it:</p>",
    `<p><a href="${href}">Sign in to Margin</a></p>`,
    "<p>It works once, for 15 minutes. If you didn't ask to sign in, you can ignore this email.</p>",
  ].join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}
