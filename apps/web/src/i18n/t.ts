import { en, type MessageKey } from "./en";

/** Look up a message and fill its `{name}` placeholders. */
export function t(key: MessageKey, values: Record<string, string | number> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = values[name];
    if (value === undefined) return match;
    return typeof value === "number" ? new Intl.NumberFormat().format(value) : value;
  });
}
