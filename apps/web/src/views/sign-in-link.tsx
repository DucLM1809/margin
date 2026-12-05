import { SIGN_IN_LINK_TOKEN } from "@margin/core/api";
import { Button, buttonVariants, IndeterminateBar } from "@margin/ui";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { SentLink, SignedInNotice } from "../account-notice";
import { t } from "../i18n/t";
import { useLibrary } from "../library-context";
import { Underline } from "./underline";
import { WELCOME_HEADING, WelcomeLayout } from "./welcome-layout";

type Landing =
  | { status: "signing-in" }
  | { status: "link-not-valid" }
  /** The API couldn't be reached or failed; the link may still work. */
  | { status: "failed" };

/** The token a sign-in link carries in its fragment, or null. */
function tokenIn(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, "")).get(SIGN_IN_LINK_TOKEN) || null;
}

/**
 * `/sign-in/link`: where the emailed link opens. It completes sign-in and
 * goes to the library, which confirms "Signed in as {email}". A link that has
 * expired or been used offers a new one.
 */
export function SignInLinkView() {
  const { library } = useLibrary();
  const navigate = useNavigate();
  // Read once: the token leaves the address bar as soon as it is taken.
  const [token] = useState(() => tokenIn(window.location.hash));
  const [landing, setLanding] = useState<Landing>(() =>
    token === null ? { status: "link-not-valid" } : { status: "signing-in" },
  );
  // Each attempt, so StrictMode's second effect run doesn't spend the link twice.
  const [attempt, setAttempt] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (token === null || started.current === attempt) return;
    started.current = attempt;
    // The link is single-use: don't leave it in history to be opened again.
    window.history.replaceState(window.history.state, "", window.location.pathname);
    void library
      .completeSignIn(token)
      .then((outcome) => {
        switch (outcome.status) {
          case "signed-in":
            void navigate("/library", {
              replace: true,
              state: { signedIn: outcome.email } satisfies SignedInNotice,
            });
            return;
          case "link-not-valid":
          case "failed":
            setLanding({ status: outcome.status });
            return;
          default: {
            const _exhaustive: never = outcome;
            return _exhaustive;
          }
        }
      })
      .catch((error: unknown) => {
        reportError(error);
        setLanding({ status: "failed" });
      });
  }, [library, navigate, token, attempt]);

  return (
    <WelcomeLayout>
      <Landed
        landing={landing}
        onTryAgain={() => {
          setLanding({ status: "signing-in" });
          setAttempt((count) => count + 1);
        }}
      />
    </WelcomeLayout>
  );
}

function Landed({ landing, onTryAgain }: { landing: Landing; onTryAgain: () => void }) {
  const headingId = useId();
  switch (landing.status) {
    case "signing-in":
      return (
        <>
          <h1 id={headingId} className={WELCOME_HEADING}>
            {t("signInLink.signingIn")}
          </h1>
          <IndeterminateBar labelledBy={headingId} className="mt-8 w-full" />
        </>
      );
    case "link-not-valid":
      return <LinkNotValid />;
    case "failed":
      return (
        <>
          <h1 className={WELCOME_HEADING}>{t("signInLink.failed.title")}</h1>
          <Underline width={260} />
          <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">
            {t("signInLink.failed.body")}
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
            <Button size="hand" onClick={onTryAgain}>
              {t("signInLink.tryAgain")}
            </Button>
            <Link
              to="/library"
              className={buttonVariants({ variant: "text", className: "no-underline" })}
            >
              {t("signInLink.toLibrary")}
            </Link>
          </div>
        </>
      );
    default: {
      const _exhaustive: never = landing;
      return _exhaustive;
    }
  }
}

/**
 * An expired or used link. "Send a new link" sends one to the address this
 * Device last asked for and opens "Check your inbox"; without one, it opens
 * the email screen.
 */
function LinkNotValid() {
  const { library } = useLibrary();
  const navigate = useNavigate();
  const [sending, setSending] = useState(false);

  const sendNew = async () => {
    setSending(true);
    try {
      const address = await library.signInAddress();
      const sent = address === null ? null : await library.requestSignInLink(address);
      if (sent?.status === "sent") {
        void navigate("/sign-in", { state: { sentTo: sent.email } satisfies SentLink });
        return;
      }
    } catch (error) {
      reportError(error);
    }
    // No address to send to, or it couldn't be sent: the email screen says why next time.
    setSending(false);
    void navigate("/sign-in");
  };

  return (
    <>
      <h1 className={WELCOME_HEADING}>{t("signInLink.notValid.title")}</h1>
      <Underline width={260} />
      <p className="m-0 mt-[18px] text-[19px] leading-normal text-ink-2">
        {t("signInLink.notValid.body")}
      </p>
      <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-3">
        <Button size="hand" disabled={sending} onClick={() => void sendNew()}>
          {t("signInLink.sendNew")}
        </Button>
        <Link
          to="/library"
          className={buttonVariants({ variant: "text", className: "no-underline" })}
        >
          {t("signInLink.toLibrary")}
        </Link>
      </div>
    </>
  );
}
