// The colours of things that only have to be told apart (the face groups of a mesh): eight in turn. The base is the series of Okabe and Ito, which stays apart
// for the common kinds of colour blindness; per theme and mode each colour is made lighter or darker until it stands out from the colour of the view. The
// number beside a colour carries the meaning, never the colour alone.
import { contrastRatio, luminance, parseHex } from "./contrast.ts";
import { getTheme, type Mode, type ThemeKey } from "./themes.ts";

export const GROUP_SERIES: readonly string[] = ["#E69F00", "#56B4E9", "#009E73", "#F0E442", "#0072B2", "#D55E00", "#CC79A7", "#9A9A9A"];

/** What every colour of the series keeps against the colour of the view. */
export const GROUP_CONTRAST = 3;
const LIGHTNESS_STEP = 0.012;

type Triple = [number, number, number];

/** Hue, saturation and lightness, each 0..1. */
function hslOf(hex: string): Triple {
  const [r, g, b] = parseHex(hex).map((v) => v / 255) as Triple;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, l > 0.5 ? d / (2 - max - min) : d / (max + min), l];
}

function hexOf([h, s, l]: Triple): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const channel = (t: number): string => {
    const u = ((t % 1) + 1) % 1;
    const v = u < 1 / 6 ? p + (q - p) * 6 * u : u < 1 / 2 ? q : u < 2 / 3 ? p + (q - p) * (2 / 3 - u) * 6 : p;
    return Math.round(v * 255).toString(16).padStart(2, "0");
  };
  return `#${channel(h + 1 / 3)}${channel(h)}${channel(h - 1 / 3)}`;
}

/** The colour, moved in its lightness alone until it keeps `target` against the ground. */
function apartFrom(colour: string, ground: string, target: number): string {
  const [h, s, start] = hslOf(colour);
  const step = luminance(ground) > 0.4 ? -LIGHTNESS_STEP : LIGHTNESS_STEP;
  let out = colour.toLowerCase();
  for (let l = start + step; contrastRatio(out, ground) < target && l > 0 && l < 1; l += step) out = hexOf([h, s, l]);
  return out;
}

const made = new Map<string, readonly string[]>();

/** The eight colours for a theme and mode; the same list every time. */
export function groupColours(theme: ThemeKey, mode: Mode): readonly string[] {
  const key = `${theme} ${mode}`;
  let colours = made.get(key);
  if (!colours) {
    const { viewport } = getTheme(theme).tokens[mode];
    colours = GROUP_SERIES.map((c) => apartFrom(c, viewport, GROUP_CONTRAST));
    made.set(key, colours);
  }
  return colours;
}

/** Black or white, whichever is easier to read on the colour. */
export const inkOn = (colour: string): string => (contrastRatio("#000000", colour) >= contrastRatio("#ffffff", colour) ? "#000000" : "#ffffff");
