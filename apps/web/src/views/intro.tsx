import type { DeviceKind } from "@margin/core";
import { buttonVariants, cn } from "@margin/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { t } from "../i18n/t";
import { DeviceIcon } from "./device-icon";

const STEPS = ["read", "mark", "sync"] as const;
type Step = (typeof STEPS)[number];

const TITLES = {
  read: "intro.read.title",
  mark: "intro.mark.title",
  sync: "intro.sync.title",
} as const satisfies Record<Step, string>;

const BODIES = {
  read: "intro.read.body",
  mark: "intro.mark.body",
  sync: "intro.sync.body",
} as const satisfies Record<Step, string>;

const MAIN_ACTION = buttonVariants({ size: "hand", className: "mt-7 w-full no-underline" });

/**
 * The 3-step intro (IntroRead, IntroMark, IntroSync): shown below
 * DESKTOP_MIN_WIDTH on the first launch on this Device, before the welcome.
 * Skip and Get started both go on to the welcome, which records that it has
 * been shown, so the intro is owed exactly as long as the welcome is.
 */
export function IntroView() {
  const [index, setIndex] = useState(0);
  const step = STEPS[index] ?? "read";
  const last = index === STEPS.length - 1;
  const heading = useRef<HTMLHeadingElement>(null);
  const turned = useRef(false);

  // Next swaps the screen in place, so a screen reader hears the new step.
  useEffect(() => {
    if (turned.current) heading.current?.focus();
    turned.current = true;
  }, [index]);

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="flex h-[calc(env(safe-area-inset-top)+104px)] shrink-0 items-center justify-between pt-[calc(env(safe-area-inset-top)+52px)] pr-5 pl-7">
        <span className="font-display text-[22px] leading-none font-extrabold tracking-[-0.02em]">
          {t("app.name")}
        </span>
        {!last && (
          <Link
            to="/welcome"
            replace
            className="flex min-h-11 items-center text-base font-semibold text-ink-2 no-underline hover:text-ink hover:underline"
          >
            {t("intro.skip")}
          </Link>
        )}
      </header>
      <main className="flex flex-1 flex-col">
        <div
          aria-hidden="true"
          className="flex min-h-0 flex-1 items-center justify-center px-7 pb-3"
        >
          <Picture step={step} />
        </div>
        <div className="flex shrink-0 flex-col px-7 pt-2 pb-[max(40px,calc(env(safe-area-inset-bottom)+16px))]">
          <StepDots index={index} />
          <h1
            ref={heading}
            tabIndex={-1}
            className="m-0 font-display text-[36px] leading-[1.05] font-extrabold tracking-[-0.025em] break-words outline-none"
          >
            {t(TITLES[step])}
          </h1>
          <p className="m-0 mt-3 text-[17px] leading-[1.45] text-ink-2">{t(BODIES[step])}</p>
          {last ? (
            <Link to="/welcome" replace className={MAIN_ACTION}>
              {t("intro.getStarted")}
            </Link>
          ) : (
            <button type="button" className={MAIN_ACTION} onClick={() => setIndex(index + 1)}>
              {t("intro.next")}
            </button>
          )}
        </div>
      </main>
    </div>
  );
}

/** Where the intro is: the current step's dot drawn long and orange. */
function StepDots({ index }: { index: number }) {
  return (
    <div
      role="img"
      aria-label={t("intro.step", { n: index + 1 })}
      className="mb-[22px] flex gap-1.5"
    >
      {STEPS.map((step, i) => (
        <span
          key={step}
          className={cn(
            "h-[5px] rounded-[3px]",
            i === index ? "w-7 bg-orange" : "w-2.5 bg-line-drop",
          )}
        />
      ))}
    </div>
  );
}

/** Each step's drawing, with a piece of the app over its corner. */
function Picture({ step }: { step: Step }) {
  switch (step) {
    case "read":
      return (
        <Drawing src="/art/welcome-reader.svg" width={290} height={352} below={34}>
          <div className="absolute right-[-6px] bottom-0 flex gap-1.5 rounded-[14px] bg-ink p-1.5 shadow-pop">
            <ThemeSwatch label={t("intro.read.day")} className="bg-card text-ink" />
            <ThemeSwatch
              label={t("intro.read.paper")}
              className="bg-tint-butter text-ink outline-[2.5px] outline-offset-[-2.5px] outline-orange outline-solid"
            />
            <ThemeSwatch label={t("intro.read.night")} className="bg-forest text-on-forest" />
          </div>
        </Drawing>
      );
    case "mark":
      return (
        <Drawing src="/art/intro-journal.svg" width={306} height={292} below={92}>
          <Card className="gap-2 px-[18px] py-4">
            <p className="m-0 font-[family-name:var(--read-literata)] text-[15px] leading-normal">
              <span className="rounded-[2px] bg-hl-butter px-0.5 py-px">
                {t("intro.mark.passage")}
              </span>
            </p>
            <p className="m-0 font-hand text-[21px] leading-[1.15] text-orange-ink">
              {t("intro.mark.note")}
            </p>
          </Card>
        </Drawing>
      );
    case "sync":
      return (
        <Drawing src="/art/intro-lamp.svg" width={283} height={270} below={104}>
          <Card className="px-4 py-2">
            <DeviceRow kind="phone" label={t("intro.sync.phone")} />
            <DeviceRow kind="tablet" label={t("intro.sync.tablet")} />
            <DeviceRow kind="computer" label={t("intro.sync.computer")} />
          </Card>
        </Drawing>
      );
    default: {
      const _exhaustive: never = step;
      return _exhaustive;
    }
  }
}

function Drawing({
  src,
  width,
  height,
  below,
  children,
}: {
  src: string;
  width: number;
  height: number;
  /** Room under the drawing for the part of the app that overlaps it. */
  below: number;
  children: ReactNode;
}) {
  return (
    <div className="relative w-[334px] max-w-full" style={{ paddingBottom: below }}>
      <div className="flex items-end justify-center" style={{ height }}>
        <img src={src} alt="" width={width} height={height} className="block max-w-full" />
      </div>
      {children}
    </div>
  );
}

function Card({ className, children }: { className: string; children: ReactNode }) {
  return (
    <div
      className={cn(
        "absolute inset-x-[18px] bottom-0 flex flex-col rounded-[14px] bg-card shadow-pop",
        className,
      )}
    >
      {children}
    </div>
  );
}

function ThemeSwatch({ label, className }: { label: string; className: string }) {
  return (
    <span
      className={cn(
        "flex size-[54px] flex-col items-center justify-center rounded-[10px] font-display text-lg leading-none font-extrabold",
        className,
      )}
    >
      {t("intro.read.sample")}
      <span className="mt-[3px] font-ui text-[10px] font-semibold">{label}</span>
    </span>
  );
}

function DeviceRow({ kind, label }: { kind: DeviceKind; label: string }) {
  return (
    <span className="flex h-10 items-center gap-3 border-b border-line-soft text-sm font-semibold last:border-b-0">
      <DeviceIcon kind={kind} />
      <span className="flex-1">{label}</span>
      <span className="font-medium text-ink-2">{t("intro.sync.page")}</span>
    </span>
  );
}
