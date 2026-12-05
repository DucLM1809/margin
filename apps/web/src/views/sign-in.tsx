import type { SignInLinkOutcome } from "@margin/core";
import { Button, buttonVariants } from "@margin/ui";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useLocation } from "react-router";
import type { MessageKey } from "../i18n/en";
import { t } from "../i18n/t";
import { sentToIn } from "../account-notice";
import { useLibrary } from "../library-context";
import { Underline } from "./underline";
import { WELCOME_HEADING, WelcomeLayout } from "./welcome-layout";

/** How long "Send again" waits after a link is sent (ms). */
export const SEND_AGAIN_DELAY = 30_000;

/** Why a link wasn't sent, as the email screen says it. */
type SendProblem = Exclude<SignInLinkOutcome["status"], "sent">;

const PROBLEM_MESSAGE = {
  "not-an-address": "signIn.notAnAddress",
  "rate-limited": "signIn.rateLimited",
  failed: "signIn.failed",
} as const satisfies Record<SendProblem, MessageKey>;

type Step =
  | { step: "email"; problem: SendProblem | null }
  | {
      step: "sent";
      email: string;
      /** When the last link went (ms since the epoch); "Send again" waits from here. */
      sentAt: number;
      /** What the last press of "Send again" did; null before one. */
      resent: SignInLinkOutcome["status"] | null;
    };

/**
 * `/sign-in`: the reader types their email and Margin sends a sign-in link,
 * then "Check your inbox" names the address, with "Send again" (waiting 30 s
 * after each send) and "Use a different email". No artboard exists for these
 * screens; they are built on the Welcome layout. Arriving with a link just
 * sent (navigation state `sentTo`) opens at "Check your inbox".
 */
export function SignInView() {
  const { library } = useLibrary();
  const location = useLocation();
  const [email, setEmail] = useState(() => sentToIn(location.state) ?? "");
  const [step, setStep] = useState<Step>(() => {
    const sentTo = sentToIn(location.state);
    return sentTo === null
      ? { step: "email", problem: null }
      : { step: "sent", email: sentTo, sentAt: Date.now(), resent: null };
  });

  // The address last sent a link from this Device fills the field, so a typo
  // can be fixed without typing it all again.
  useEffect(() => {
    let cancelled = false;
    void library.signInAddress().then((address) => {
      if (!cancelled && address !== null) setEmail((typed) => typed || address);
    });
    return () => {
      cancelled = true;
    };
  }, [library]);

  return (
    <WelcomeLayout>
      {step.step === "email" ? (
        <EmailStep
          email={email}
          onEmailChange={setEmail}
          problem={step.problem}
          onSent={(sentTo) => {
            setEmail(sentTo);
            setStep({ step: "sent", email: sentTo, sentAt: Date.now(), resent: null });
          }}
          onProblem={(problem) => setStep({ step: "email", problem })}
        />
      ) : (
        <SentStep
          email={step.email}
          sentAt={step.sentAt}
          resent={step.resent}
          onSendAgain={async () => {
            const outcome = await library.requestSignInLink(step.email);
            setStep({
              ...step,
              resent: outcome.status,
              sentAt: outcome.status === "sent" ? Date.now() : step.sentAt,
            });
          }}
          onDifferentEmail={() => setStep({ step: "email", problem: null })}
        />
      )}
    </WelcomeLayout>
  );
}

function EmailStep({
  email,
  onEmailChange,
  problem,
  onSent,
  onProblem,
}: {
  email: string;
  onEmailChange: (email: string) => void;
  problem: SendProblem | null;
  onSent: (email: string) => void;
  onProblem: (problem: SendProblem) => void;
}) {
  const { library } = useLibrary();
  const [sending, setSending] = useState(false);
  const fieldId = useId();
  const problemId = useId();
  const field = useRef<HTMLInputElement>(null);

  // A problem puts the reader back in the field to fix it.
  useEffect(() => {
    if (problem !== null) field.current?.focus();
  }, [problem]);

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    const outcome = await library
      .requestSignInLink(email)
      .catch((error: unknown): SignInLinkOutcome => {
        reportError(error);
        return { status: "failed" };
      });
    setSending(false);
    if (outcome.status === "sent") onSent(outcome.email);
    else onProblem(outcome.status);
  };

  return (
    <>
      <h1 className={WELCOME_HEADING}>{t("signIn.title")}</h1>
      <Underline width={180} />
      <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">{t("signIn.body")}</p>
      <form
        noValidate
        onSubmit={(event) => void send(event)}
        className="mt-8 flex w-full flex-col gap-2"
      >
        <label htmlFor={fieldId} className="text-[15px] font-bold">
          {t("signIn.email")}
        </label>
        <input
          ref={field}
          id={fieldId}
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          // The one thing to do on this screen.
          autoFocus
          required
          value={email}
          onChange={(event) => onEmailChange(event.target.value)}
          aria-invalid={problem === "not-an-address"}
          aria-describedby={problem === null ? undefined : problemId}
          className="h-12 w-full rounded-md border-[1.5px] border-line bg-card px-3.5 font-ui text-[17px] text-ink hover:border-line-drop focus-visible:border-ink aria-invalid:border-danger"
        />
        <p id={problemId} role="alert" className="m-0 min-h-6 text-[15px] text-danger">
          {problem === null ? null : t(PROBLEM_MESSAGE[problem])}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3">
          <Button type="submit" size="hand" disabled={sending}>
            {sending ? t("signIn.sending") : t("signIn.send")}
          </Button>
          <Link
            to="/library"
            className={buttonVariants({ variant: "text", className: "no-underline" })}
          >
            {t("signIn.notNow")}
          </Link>
        </div>
      </form>
    </>
  );
}

function SentStep({
  email,
  sentAt,
  resent,
  onSendAgain,
  onDifferentEmail,
}: {
  email: string;
  sentAt: number;
  resent: SignInLinkOutcome["status"] | null;
  onSendAgain: () => Promise<void>;
  onDifferentEmail: () => void;
}) {
  const secondsLeft = useSecondsUntil({
    deadline: sentAt + SEND_AGAIN_DELAY,
    most: SEND_AGAIN_DELAY / 1000,
  });
  const [sending, setSending] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  // Arriving here moves focus to the news, so screen readers read it.
  useEffect(() => heading.current?.focus(), []);

  return (
    <>
      <h1 ref={heading} tabIndex={-1} className={`${WELCOME_HEADING} outline-none`}>
        {t("checkInbox.title")}
      </h1>
      <Underline width={260} />
      <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">
        {t("checkInbox.body", { email })}
      </p>
      <p role="status" className="m-0 mt-4 min-h-6 text-[15px] text-ink-2">
        {resentMessage({ resent, email })}
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button
          variant="outline"
          disabled={secondsLeft > 0 || sending}
          onClick={() => {
            setSending(true);
            void onSendAgain().finally(() => setSending(false));
          }}
        >
          {secondsLeft > 0
            ? t("checkInbox.sendAgainIn", { seconds: secondsLeft })
            : t("checkInbox.sendAgain")}
        </Button>
        <Button variant="text" onClick={onDifferentEmail}>
          {t("checkInbox.differentEmail")}
        </Button>
      </div>
    </>
  );
}

function resentMessage({
  resent,
  email,
}: {
  resent: SignInLinkOutcome["status"] | null;
  email: string;
}): string | null {
  switch (resent) {
    case null:
      return null;
    case "sent":
      return t("checkInbox.sentAgain", { email });
    case "rate-limited":
    case "not-an-address":
    case "failed":
      return t(PROBLEM_MESSAGE[resent]);
    default: {
      const _exhaustive: never = resent;
      return _exhaustive;
    }
  }
}

/**
 * Whole seconds left until `deadline` (ms since the epoch), from 0 to `most`;
 * 0 once it has passed. Ticks each second until then.
 */
function useSecondsUntil({ deadline, most }: { deadline: number; most: number }): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (time >= deadline) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [deadline]);
  return Math.min(most, Math.max(0, Math.ceil((deadline - now) / 1000)));
}
