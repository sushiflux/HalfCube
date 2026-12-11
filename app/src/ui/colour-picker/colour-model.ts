// The arithmetic of the colour picker: colours written #rrggbb (sRGB), the hue / saturation / value form the sliders edit, and the live reading of a typed
// hex text or number. Pure functions with no React and no DOM, tested in Node. A colour is always stored as lowercase #rrggbb; the picker shows it in capitals.

/** Hue in degrees 0 to 360 (360 is the same colour as 0), saturation and value from 0 to 1. */
export type Hsv = readonly [hue: number, saturation: number, value: number];

export const HUE_MAX = 360;

const HEX = /^#[0-9a-fA-F]{6}$/;

/** True for a colour written #rrggbb (either case). */
export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The 0 to 255 channels of a #rrggbb colour; null for anything else. */
export function hexToRgb(hex: string): [number, number, number] | null {
  if (!isHex(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The lowercase #rrggbb of channels (rounded, held inside 0 to 255). */
export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Hue (0 up to but not including 360), saturation and value of channels from 0 to 255. A grey has hue 0 and saturation 0; black has value 0. */
export function rgbToHsv(r: number, g: number, b: number): Hsv {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === rn) h = ((gn - bn) / d + 6) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
  }
  return [h, max === 0 ? 0 : d / max, max];
}

/** The 0 to 255 channels (not rounded) of a hue, saturation and value; the inputs are held inside their ranges, a hue of 360 is a hue of 0. */
export function hsvToRgb(hue: number, saturation: number, value: number): [number, number, number] {
  const h = clamp(hue, 0, HUE_MAX) % HUE_MAX;
  const s = clamp(saturation, 0, 1);
  const v = clamp(value, 0, 1);
  const channel = (n: number): number => {
    const k = (n + h / 60) % 6;
    return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
  };
  return [channel(5), channel(3), channel(1)];
}

/** The HSV of a #rrggbb colour; null for anything else. */
export function hexToHsv(hex: string): Hsv | null {
  const rgb = hexToRgb(hex);
  return rgb ? rgbToHsv(...rgb) : null;
}

/** The lowercase #rrggbb of a hue, saturation and value. */
export function hsvToHex(hsv: Hsv): string {
  return rgbToHex(...hsvToRgb(hsv[0], hsv[1], hsv[2]));
}

/** A colour with its letters lowercased ("#E8741F" -> "#e8741f"), as the document stores it. */
export const normaliseHex = (hex: string): string => hex.toLowerCase();

/** The colour at the two ends of a slider's track while the other two parts stay as they are: what the gradient behind the thumb runs between. */
export function trackEnds(part: "saturation" | "value", hsv: Hsv): [string, string] {
  return part === "saturation" ? [hsvToHex([hsv[0], 0, hsv[2]]), hsvToHex([hsv[0], 1, hsv[2]])] : ["#000000", hsvToHex([hsv[0], hsv[1], 1])];
}

// ---------------------------------------------------------------------------------------------------------------------------------- live reading of typed text

/** What a typed hex text is. Unfinished text is a problem as long as it is unfinished, so the field says how far it is; nothing is applied until it is "ok". */
export type HexCheck =
  | { state: "empty" }
  | { state: "ok"; hex: string }
  | { state: "char"; char: string; index: number }
  | { state: "short"; length: number }
  | { state: "long"; length: number };

/** Reads a typed colour: a leading # is optional, then exactly six digits 0 to 9 and A to F. A wrong character is reported before the length. */
export function checkHex(text: string): HexCheck {
  const raw = text.trim();
  if (raw === "" || raw === "#") return { state: "empty" };
  const digits = raw.startsWith("#") ? raw.slice(1) : raw;
  const bad = /[^0-9a-fA-F]/.exec(digits);
  if (bad) return { state: "char", char: bad[0], index: bad.index };
  if (digits.length < 6) return { state: "short", length: digits.length };
  if (digits.length > 6) return { state: "long", length: digits.length };
  return { state: "ok", hex: `#${digits.toLowerCase()}` };
}

/** What a typed number is: a whole or decimal number (comma or point), inside a range. */
export type NumberCheck =
  | { state: "empty" }
  | { state: "ok"; value: number }
  | { state: "notNumber" }
  | { state: "range"; value: number };

/**
 * Reads a typed number (digits with an optional decimal comma or point, which may still be waiting for its digits, no exponent) that has to lie from `min` to `max`.
 * With `whole` only an integer is accepted ("12,5" is then "notNumber"). A minus sign is "range" when it makes a readable number, so the message can say the value.
 */
export function checkNumber(text: string, min: number, max: number, whole = false): NumberCheck {
  const raw = text.trim();
  if (raw === "") return { state: "empty" };
  const m = /^(-?)(\d+)(?:[.,](\d*))?$/.exec(raw);
  if (!m || (whole && m[3] !== undefined)) return { state: "notNumber" };
  const value = Number(`${m[1]}${m[2]}${m[3] === undefined ? "" : `.${m[3]}`}`);
  if (!Number.isFinite(value)) return { state: "notNumber" };
  return value < min || value > max ? { state: "range", value } : { state: "ok", value };
}

// ---------------------------------------------------------------------------------------------------------------------------------- slider arithmetic

/** What a key does to a slider: the new value, or null for a key that is not the slider's. Arrows step by `step`, Page keys by ten steps, Home and End go to the ends. */
export function sliderKeyValue(key: string, value: number, min: number, max: number, step: number): number | null {
  switch (key) {
    case "ArrowLeft":
    case "ArrowDown":
      return clamp(value - step, min, max);
    case "ArrowRight":
    case "ArrowUp":
      return clamp(value + step, min, max);
    case "PageDown":
      return clamp(value - step * 10, min, max);
    case "PageUp":
      return clamp(value + step * 10, min, max);
    case "Home":
      return min;
    case "End":
      return max;
    default:
      return null;
  }
}

/** The value a pointer at `fraction` (0 to 1 along the track) stands for, rounded to the step and held inside the range. */
export function sliderPointerValue(fraction: number, min: number, max: number, step: number): number {
  const raw = min + clamp(fraction, 0, 1) * (max - min);
  return clamp(Math.round(raw / step) * step, min, max);
}
