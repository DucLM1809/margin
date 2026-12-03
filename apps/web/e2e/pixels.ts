import type { Page } from "@playwright/test";
import { inflateSync } from "node:zlib";

/** An sRGB colour, each channel 0–255. */
export interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** A box in the page's viewport (CSS px). */
export interface ViewportBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The colours drawn in a box of the page, as screenshotted: what the reader
 * sees, the Book's frame and anything laid over it included.
 */
export async function pixelsIn(page: Page, box: ViewportBox): Promise<Rgb[]> {
  const png = await page.screenshot({
    clip: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: Math.max(1, Math.round(box.width)),
      height: Math.max(1, Math.round(box.height)),
    },
    animations: "disabled",
    scale: "css",
  });
  return decodePng(png);
}

/** The colour covering most of the pixels. */
export function dominant(pixels: readonly Rgb[]): Rgb {
  const counts = new Map<string, { colour: Rgb; count: number }>();
  for (const colour of pixels) {
    const key = `${colour.r},${colour.g},${colour.b}`;
    const seen = counts.get(key) ?? { colour, count: 0 };
    seen.count++;
    counts.set(key, seen);
  }
  const [top] = [...counts.values()].sort((a, b) => b.count - a.count);
  if (!top) throw new Error("No pixels");
  return top.colour;
}

/** A CSS hex colour (#rrggbb) as Rgb. */
export function fromHex(hex: string): Rgb {
  const match = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!match) throw new Error(`Not a hex colour: ${hex}`);
  const [, r = "0", g = "0", b = "0"] = match;
  return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16) };
}

/** The largest difference between two colours' channels. */
export function distance(a: Rgb, b: Rgb): number {
  return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));
}

/** WCAG 2 contrast ratio between two colours. */
export function contrast(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
}

function luminance({ r, g, b }: Rgb): number {
  const linear = (channel: number) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

/** The pixels of an 8-bit RGB or RGBA, non-interlaced PNG, as Playwright's screenshots are. */
function decodePng(png: Buffer): Rgb[] {
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  for (let at = 8; at < png.length;) {
    const length = png.readUInt32BE(at);
    const type = png.toString("ascii", at + 4, at + 8);
    const body = png.subarray(at + 8, at + 8 + length);
    if (type === "IHDR") {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      const [depth, colourType, , , interlace] = body.subarray(8);
      if (depth !== 8 || interlace !== 0 || (colourType !== 2 && colourType !== 6)) {
        throw new Error("Unsupported PNG");
      }
      channels = colourType === 6 ? 4 : 3;
    } else if (type === "IDAT") {
      data.push(body);
    }
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const rows: Uint8Array[] = [];
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const previous = rows[y - 1] ?? new Uint8Array(stride);
    const row = new Uint8Array(stride);
    for (let i = 0; i < stride; i++) {
      const left = i >= channels ? (row[i - channels] ?? 0) : 0;
      const up = previous[i] ?? 0;
      const upLeft = i >= channels ? (previous[i - channels] ?? 0) : 0;
      const byte = line[i] ?? 0;
      row[i] = (byte + predict({ filter, left, up, upLeft })) & 0xff;
    }
    rows.push(row);
  }
  return rows.flatMap((row) =>
    Array.from({ length: width }, (_, x) => ({
      r: row[x * channels] ?? 0,
      g: row[x * channels + 1] ?? 0,
      b: row[x * channels + 2] ?? 0,
    })),
  );
}

function predict({
  filter,
  left,
  up,
  upLeft,
}: {
  filter: number;
  left: number;
  up: number;
  upLeft: number;
}): number {
  switch (filter) {
    case 1:
      return left;
    case 2:
      return up;
    case 3:
      return Math.floor((left + up) / 2);
    case 4: {
      const p = left + up - upLeft;
      const pa = Math.abs(p - left);
      const pb = Math.abs(p - up);
      const pc = Math.abs(p - upLeft);
      return pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
    }
    default:
      return 0;
  }
}
