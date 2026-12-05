import type { DeviceDescription, DeviceKind } from "./api/auth";

/** What a browser says about itself (a Navigator has both). */
export interface BrowserFacts {
  userAgent: string;
  maxTouchPoints: number;
}

// Checked in order: Edge, Opera and Samsung Internet also say Chrome, and
// Chrome also says Safari.
const BROWSERS: readonly (readonly [RegExp, string])[] = [
  [/\bEdg(e|A|iOS)?\//, "Edge"],
  [/\bOPR\//, "Opera"],
  [/\bSamsungBrowser\//, "Samsung Internet"],
  [/\b(Firefox|FxiOS)\//, "Firefox"],
  [/\b(Chrome|CriOS|HeadlessChrome)\//, "Chrome"],
  [/\bVersion\/.*\bSafari\//, "Safari"],
];

type System = { name: string; kind: DeviceKind };

function systemOf({ userAgent, maxTouchPoints }: BrowserFacts): System | null {
  if (/\biPhone\b/.test(userAgent)) return { name: "iPhone", kind: "phone" };
  // iPadOS asks for desktop sites as a Mac; only touch gives it away.
  if (/\biPad\b/.test(userAgent) || (/\bMacintosh\b/.test(userAgent) && maxTouchPoints > 1)) {
    return { name: "iPad", kind: "tablet" };
  }
  if (/\bAndroid\b/.test(userAgent)) {
    return { name: "Android", kind: /\bMobile\b/.test(userAgent) ? "phone" : "tablet" };
  }
  if (/\bMacintosh\b/.test(userAgent)) return { name: "Mac", kind: "computer" };
  if (/\bWindows\b/.test(userAgent)) return { name: "Windows", kind: "computer" };
  if (/\bCrOS\b/.test(userAgent)) return { name: "ChromeOS", kind: "computer" };
  if (/\bLinux\b/.test(userAgent)) return { name: "Linux", kind: "computer" };
  return null;
}

/**
 * How a Device introduces itself when it signs in: its browser and system,
 * such as "Chrome on Mac" or "Safari on iPhone", and its kind.
 */
export function describeDevice(facts: BrowserFacts): DeviceDescription {
  const browser = BROWSERS.find(([pattern]) => pattern.test(facts.userAgent))?.[1] ?? "A browser";
  const system = systemOf(facts);
  return system
    ? { name: `${browser} on ${system.name}`, kind: system.kind }
    : { name: browser, kind: "computer" };
}
