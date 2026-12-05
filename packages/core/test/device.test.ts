import { describe, expect, it } from "vitest";
import { describeDevice } from "../src/device";

// Real user agents, as each browser sent them.
const AGENTS = {
  chromeMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  headlessLinux:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  safariIpad:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  firefoxWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  chromeAndroidPhone:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  chromeAndroidTablet:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  samsungAndroid:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
} as const;

describe("a Device's name and kind", () => {
  it.each([
    { userAgent: AGENTS.chromeMac, maxTouchPoints: 0, name: "Chrome on Mac", kind: "computer" },
    {
      userAgent: AGENTS.headlessLinux,
      maxTouchPoints: 0,
      name: "Chrome on Linux",
      kind: "computer",
    },
    { userAgent: AGENTS.safariIphone, maxTouchPoints: 5, name: "Safari on iPhone", kind: "phone" },
    { userAgent: AGENTS.chromeIphone, maxTouchPoints: 5, name: "Chrome on iPhone", kind: "phone" },
    // iPadOS asks for desktop sites, so only touch tells it from a Mac.
    { userAgent: AGENTS.safariIpad, maxTouchPoints: 5, name: "Safari on iPad", kind: "tablet" },
    {
      userAgent: AGENTS.firefoxWindows,
      maxTouchPoints: 0,
      name: "Firefox on Windows",
      kind: "computer",
    },
    { userAgent: AGENTS.edgeWindows, maxTouchPoints: 0, name: "Edge on Windows", kind: "computer" },
    {
      userAgent: AGENTS.chromeAndroidPhone,
      maxTouchPoints: 5,
      name: "Chrome on Android",
      kind: "phone",
    },
    {
      userAgent: AGENTS.chromeAndroidTablet,
      maxTouchPoints: 5,
      name: "Chrome on Android",
      kind: "tablet",
    },
    {
      userAgent: AGENTS.samsungAndroid,
      maxTouchPoints: 5,
      name: "Samsung Internet on Android",
      kind: "phone",
    },
    {
      userAgent: AGENTS.chromebook,
      maxTouchPoints: 0,
      name: "Chrome on ChromeOS",
      kind: "computer",
    },
  ] as const)("$name is a $kind", ({ userAgent, maxTouchPoints, name, kind }) => {
    expect(describeDevice({ userAgent, maxTouchPoints })).toEqual({ name, kind });
  });

  it("names a browser it doesn't know after its system", () => {
    expect(
      describeDevice({ userAgent: "Mozilla/5.0 (X11; Linux x86_64)", maxTouchPoints: 0 }),
    ).toEqual({ name: "A browser on Linux", kind: "computer" });
  });

  it("still has a name when it knows neither", () => {
    expect(describeDevice({ userAgent: "", maxTouchPoints: 0 })).toEqual({
      name: "A browser",
      kind: "computer",
    });
  });
});
