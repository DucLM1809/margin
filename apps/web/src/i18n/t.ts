import { en, type MessageKey } from "./en";

type Values = Record<string, string | number>;

/** Messages with a singular and a plural form, named without the `.one`/`.other` ending. */
type PluralMessage = {
  [K in MessageKey]: K extends `${infer Base}.one`
    ? `${Base}.other` extends MessageKey
      ? Base
      : never
    : never;
}[MessageKey];

const numbers = new Intl.NumberFormat();
const plurals = new Intl.PluralRules("en");
const percents = new Intl.NumberFormat(undefined, { style: "percent", maximumFractionDigits: 0 });

/** A number written for the reader's locale, as messages show it. */
export function formatNumber(value: number): string {
  return numbers.format(value);
}

/** A share from 0 to 1 written as a whole percentage, such as "42%". */
export function formatPercent(fraction: number): string {
  return percents.format(fraction);
}

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });

/** Each unit a time ago is told in, and how many milliseconds it is. */
const TIME_UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
];

/**
 * How long before `now` a time was, in the largest unit it spans, such as
 * "2 hours ago" or "yesterday"; "just now" within the minute (or a time
 * ahead of this Device's clock).
 */
export function formatTimeAgo({ at, now }: { at: number; now: number }): string {
  const elapsed = now - at;
  for (const [unit, length] of TIME_UNITS) {
    if (elapsed >= length) return relative.format(-Math.floor(elapsed / length), unit);
  }
  return t("time.justNow");
}

/** Look up a message and fill its `{name}` placeholders. */
export function t(key: MessageKey, values: Values = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    if (value === undefined) return match;
    return typeof value === "number" ? formatNumber(value) : value;
  });
}

/** Look up the singular or plural form of a message for `count`, and fill it. */
export function tPlural(
  { key, count }: { key: PluralMessage; count: number },
  values: Values = {},
): string {
  return t(plurals.select(count) === "one" ? `${key}.one` : `${key}.other`, values);
}
