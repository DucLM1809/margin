import type { AccountState, DeleteAccountOutcome, Library } from "@margin/core";
import { Button, buttonVariants, cn, Toast } from "@margin/ui";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { FLOATING_TOAST, useToast } from "../use-toast";
import { useLibraryLoad, type LibraryState } from "../library-context";
import { usePrefersReducedMotion } from "../reading-style";
import { AppShell, TITLE_HEADING, useDesktopLayout } from "./app-shell";
import { exportableIn, ExportNotesButton, type Exportable } from "./export-notes";
import { LibraryLoadError } from "./library-load-error";
import {
  ReadingSample,
  ReadingSampleLine,
  ReadingSettingsControls,
} from "./reading-settings-controls";
import { SyncSection } from "./sync-section";

/** Each Settings section's heading. */
const SECTION_HEADING =
  "m-0 font-display text-[30px] leading-tight font-extrabold tracking-[-0.02em]";

/** Each Settings section's heading on a phone. */
const PHONE_SECTION_HEADING =
  "m-0 font-display text-2xl leading-tight font-extrabold tracking-[-0.015em]";

/** The section heading for the layout. */
function useSectionHeading(): string {
  return useDesktopLayout() ? SECTION_HEADING : PHONE_SECTION_HEADING;
}

/** On a phone, a rule above the section, as the artboard separates them. */
function Ruled({ children }: { children: ReactNode }) {
  return useDesktopLayout() ? (
    children
  ) : (
    <div className="border-t border-line pt-[22px]">{children}</div>
  );
}

/**
 * `/settings`: the Reading settings every Book opens with, with a live sample;
 * Sync (its switch, status and the Account's Devices); the Account (sign in,
 * or the address and Sign out); and Export. On a phone, the Settings
 * artboard: a sample line over Segmented controls, and a rule between sections.
 * The library error offers Settings, so when the library failed to open the
 * error shows here too.
 */
export function SettingsView() {
  const load = useLibraryLoad();
  const desktop = useDesktopLayout();
  const sectionHeading = useSectionHeading();
  return (
    <AppShell>
      <h1 className={desktop ? TITLE_HEADING : cn(TITLE_HEADING, "text-[46px] leading-none")}>
        {t("settings.title")}
      </h1>
      {load.status === "open" ? (
        <>
          <ReadingDefaults
            readingSettings={load.state.readingSettings}
            changeReadingSettings={load.state.changeReadingSettings}
          />
          <Ruled>
            <SyncSection
              library={load.state.library}
              account={load.state.account}
              status={load.state.syncStatus}
              headingClassName={sectionHeading}
            />
          </Ruled>
          <Ruled>
            <AccountSection library={load.state.library} account={load.state.account} />
          </Ruled>
          <Ruled>
            <YourNotes library={load.state.library} />
          </Ruled>
        </>
      ) : (
        <LibraryLoadError failure={load.failure} level={2} openSettings={false} />
      )}
    </AppShell>
  );
}

function ReadingDefaults({
  readingSettings,
  changeReadingSettings,
}: Pick<LibraryState, "readingSettings" | "changeReadingSettings">) {
  const reducedMotion = usePrefersReducedMotion();
  if (!useDesktopLayout()) {
    return (
      <section aria-labelledby="reading-defaults" className="flex flex-col gap-3.5">
        <h2 id="reading-defaults" className={PHONE_SECTION_HEADING}>
          {t("settings.readingDefaults")}
        </h2>
        <ReadingSampleLine settings={readingSettings} />
        <ReadingSettingsControls
          fields={["theme", "typeface", "textSize"]}
          settings={readingSettings}
          onChange={changeReadingSettings}
          reducedMotion={reducedMotion}
          form="segments"
        />
      </section>
    );
  }
  return (
    // The controls in one column, the sample beside them on a wide window (Tailwind's
    // xl, 1,280 px), below them on a narrower one.
    <section
      aria-labelledby="reading-defaults"
      className="grid grid-cols-1 items-start gap-x-[clamp(32px,5vw,72px)] gap-y-8 xl:grid-cols-[minmax(320px,460px)_minmax(0,1fr)]"
    >
      <div className="flex min-w-0 flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h2 id="reading-defaults" className={SECTION_HEADING}>
            {t("settings.readingDefaults")}
          </h2>
          <p className="m-0 text-[15px] text-ink-2">{t("settings.readingDefaults.body")}</p>
        </div>
        <ReadingSettingsControls
          fields={["theme", "typeface", "textSize"]}
          settings={readingSettings}
          onChange={changeReadingSettings}
          reducedMotion={reducedMotion}
        />
      </div>
      <ReadingSample settings={readingSettings} />
    </section>
  );
}

/**
 * The Account section: signed out, a way to sign in; signed in, the address,
 * Sign out, which keeps everything on this Device, and Delete Account.
 */
function AccountSection({ library, account }: { library: Library; account: AccountState }) {
  const [toast, setToast] = useToast();
  const [signingOut, setSigningOut] = useState(false);
  const heading = useSectionHeading();

  const signOut = () => {
    setSigningOut(true);
    void library
      .signOut()
      .then(() => setToast(t("account.signedOut")))
      .catch((error: unknown) => reportError(error))
      .finally(() => setSigningOut(false));
  };

  return (
    <section aria-labelledby="account" className="flex max-w-[460px] flex-col gap-4">
      <h2 id="account" className={heading}>
        {t("settings.account")}
      </h2>
      {account.status === "signed-in" ? (
        <>
          <p className="m-0 flex flex-col text-[15px] text-ink-2">
            {t("settings.account.signedInAs")}
            <span className="text-[17px] font-bold break-all text-ink">{account.email}</span>
          </p>
          <p className="m-0 text-[15px] text-ink-2">{t("settings.account.signOutKeeps")}</p>
          <Button variant="outline" className="self-start" disabled={signingOut} onClick={signOut}>
            {t("settings.account.signOut")}
          </Button>
          <DeleteAccount library={library} onDeleted={() => setToast(t("account.deleted"))} />
        </>
      ) : (
        <>
          <p className="m-0 text-[15px] text-ink-2">{t("settings.account.signedOutBody")}</p>
          <Link to="/sign-in" className={buttonVariants({ className: "self-start no-underline" })}>
            {t("settings.account.signIn")}
          </Link>
        </>
      )}
      <Toast className={FLOATING_TOAST}>{toast}</Toast>
    </section>
  );
}

/** How Delete Account is going: not asked, asking to confirm, deleting, or failed (asking again). */
type Deletion = "idle" | "confirming" | "deleting" | "failed";

/**
 * Delete Account, which asks inline before it deletes. Deleted, the Device is
 * signed out and the section shows sign-in; failed, the confirm stays and says so.
 */
function DeleteAccount({ library, onDeleted }: { library: Library; onDeleted: () => void }) {
  const [deletion, setDeletion] = useState<Deletion>("idle");
  const deleteButton = useRef<HTMLButtonElement>(null);
  const keepButton = useRef<HTMLButtonElement>(null);
  // Set by Keep it: the focus goes back to Delete Account.
  const kept = useRef(false);
  const questionId = useId();
  const asking = deletion !== "idle";

  useEffect(() => {
    if (asking) {
      keepButton.current?.focus();
    } else if (kept.current) {
      kept.current = false;
      deleteButton.current?.focus();
    }
  }, [asking]);

  const keep = () => {
    kept.current = true;
    setDeletion("idle");
  };

  const settle = (outcome: DeleteAccountOutcome) => {
    switch (outcome.status) {
      case "deleted":
        onDeleted();
        return;
      case "signed-out":
        // Signed out already (elsewhere): the section shows sign-in.
        return;
      case "offline":
      case "failed":
        setDeletion("failed");
        return;
      default: {
        const _exhaustive: never = outcome;
        return _exhaustive;
      }
    }
  };

  const confirmDelete = () => {
    setDeletion("deleting");
    library
      .deleteAccount()
      .then(settle)
      .catch((error: unknown) => {
        reportError(new Error("Deleting the Account failed", { cause: error }));
        setDeletion("failed");
      });
  };

  if (!asking) {
    return (
      <Button
        ref={deleteButton}
        variant="danger-text"
        className="self-start"
        onClick={() => setDeletion("confirming")}
      >
        {t("settings.account.delete")}
      </Button>
    );
  }

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      className="flex flex-col gap-4 rounded-[18px] border-[1.5px] border-danger bg-card px-[clamp(16px,2.4vw,24px)] py-5"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || deletion === "deleting") return;
        event.preventDefault();
        keep();
      }}
    >
      <p id={questionId} className="m-0 text-[17px] leading-normal">
        <strong>{t("settings.account.deleteConfirm")}</strong> {t("settings.account.deleteErases")}
      </p>
      {deletion === "failed" ? (
        <p role="alert" className="m-0 text-[15px] text-danger">
          {t("settings.account.deleteFailed")}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-3">
        <Button
          ref={keepButton}
          variant="outline"
          disabled={deletion === "deleting"}
          onClick={keep}
        >
          {t("settings.account.keep")}
        </Button>
        <Button variant="danger" disabled={deletion === "deleting"} onClick={confirmDelete}>
          {t("settings.account.confirmDelete")}
        </Button>
      </div>
    </div>
  );
}

/** The "Your notes" section: Export every Book's Highlights and Notes. */
function YourNotes({ library }: { library: Library }) {
  const [exportable, setExportable] = useState<Exportable>("counting");
  const desktop = useDesktopLayout();

  useEffect(() => {
    let cancelled = false;
    library
      .highlightsByBook()
      .then((groups) => {
        if (!cancelled) setExportable(exportableIn(groups));
      })
      .catch((error: unknown) => {
        reportError(error);
        // Uncounted, Export stays on offer; it says so itself if it fails.
        if (!cancelled) setExportable("some");
      });
    return () => {
      cancelled = true;
    };
  }, [library]);

  return (
    <section aria-labelledby="your-notes" className="flex max-w-[460px] flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <h2 id="your-notes" className={desktop ? SECTION_HEADING : PHONE_SECTION_HEADING}>
          {t("settings.yourNotes")}
        </h2>
        {desktop ? (
          <p className="m-0 text-[15px] text-ink-2">{t("settings.yourNotes.body")}</p>
        ) : null}
      </div>
      <ExportNotesButton
        scope={{ kind: "all" }}
        label={t("export.allAsMarkdown")}
        exportable={exportable}
        className={desktop ? "" : "items-stretch"}
      />
      {desktop ? null : (
        <p className="m-0 mt-1.5 font-hand text-[19px] leading-[1.3] text-orange-ink">
          {t("import.onDevice")}
        </p>
      )}
    </section>
  );
}
