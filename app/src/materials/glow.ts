// The light a surface gives off by itself (Appearance.glow): the light colours a user picks from, how a stored colour is read back, and the plain appearance a part
// without one of its own gets to carry its light. The document holds a colour and a strength only; the warmth in kelvin is found again from the colour. Pure.
import type { Appearance } from "../document/types.ts";
import type { Language } from "../i18n/registry.ts";
import glowNames from "./glow-names.json" with { type: "json" };
import { PLAIN_LOOK } from "./appearance.ts";

export const KELVIN_MIN = 1900;
export const KELVIN_MAX = 6500;
export const KELVIN_STEP = 100;
export const KELVIN_DEFAULT = 2700;

/** The strengths a user can set; the document takes up to MAX_GLOW_STRENGTH. */
export const GLOW_MIN_STRENGTH = 0.5;
export const GLOW_MAX_STRENGTH = 100;
export const GLOW_DEFAULT_STRENGTH = 50;

/**
 * How strongly the 3D view draws a glowing surface. The curve from light to the screen turns very bright colours white, and in the view the surface itself is all
 * there is to see of its light; so what is brighter than the screen grows slowly there. Stronger stays brighter, and the colour can be told.
 */
export const glowInView = (strength: number): number => (strength <= 1 ? strength : 1 + 0.35 * Math.log(strength));

/** The coloured lights beside white, in the order of the choice. None of them is close to a colour of the white light. */
export const GLOW_COLOURS = [
  { id: "red", color: "#ff3b30" },
  { id: "orange", color: "#ffa200" },
  { id: "green", color: "#34c759" },
  { id: "turquoise", color: "#00c7d9" },
  { id: "blue", color: "#2f7bff" },
  { id: "violet", color: "#b44cff" },
] as const;

const hex = (linear: number): string => {
  const v = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, "0");
};
/** The stored colour "#rrggbb" of linear light (each part 0 to 1). */
export const colorOfLinear = (r: number, g: number, b: number): string => `#${hex(r)}${hex(g)}${hex(b)}`;

/**
 * The colour of a warm or cold white, "#rrggbb": the place on the Planckian locus (cubic spline of Kim et al., 1667 K to 25000 K) as linear sRGB, its largest
 * part at full.
 */
export function kelvinColor(kelvin: number): string {
  const t = kelvin;
  const x = t <= 4000 ? -0.2661239e9 / t ** 3 - 0.234358e6 / t ** 2 + 0.8776956e3 / t + 0.17991 : -3.0258469e9 / t ** 3 + 2.1070379e6 / t ** 2 + 0.2226347e3 / t + 0.24039;
  const y =
    t <= 2222
      ? -1.1063814 * x ** 3 - 1.3481102 * x ** 2 + 2.18555832 * x - 0.20219683
      : t <= 4000
        ? -0.9549476 * x ** 3 - 1.37418593 * x ** 2 + 2.09137015 * x - 0.16748867
        : 3.081758 * x ** 3 - 5.8733867 * x ** 2 + 3.75112997 * x - 0.37001483;
  const [X, Y, Z] = [x / y, 1, (1 - x - y) / y];
  const rgb = [3.2406 * X - 1.5372 * Y - 0.4986 * Z, -0.9689 * X + 1.8758 * Y + 0.0415 * Z, 0.0557 * X - 0.204 * Y + 1.057 * Z].map((v) => Math.max(0, v));
  const top = Math.max(...rgb);
  return `#${rgb.map((v) => hex(v / top)).join("")}`;
}

const channels = (color: string): number[] => [1, 3, 5].map((i) => Number.parseInt(color.slice(i, i + 2), 16));

/** How far a colour may lie from the white light, per channel of 255, and still be read as white. */
const WHITE_TOLERANCE = 6;

/** The kelvin of a stored colour: the nearest white light; null: it is a coloured light. */
export function kelvinOfColor(color: string): number | null {
  const own = channels(color);
  let best: { kelvin: number; off: number } | null = null;
  for (let kelvin = KELVIN_MIN; kelvin <= KELVIN_MAX; kelvin += KELVIN_STEP) {
    const white = channels(kelvinColor(kelvin));
    const off = own.reduce((sum, v, i) => sum + Math.abs(v - white[i]!), 0);
    if (off <= WHITE_TOLERANCE * 3 && (best === null || off < best.off)) best = { kelvin, off };
  }
  return best?.kelvin ?? null;
}

/** The names of the appearance a part without one gets for its light, by the language it was made in. */
// Beside the code and not in the text files: isPlainGlow needs the names of all languages at once, and only the chosen one is loaded.
const PLAIN_GLOW_NAMES: Readonly<Record<Language, string>> = glowNames;

/** The appearance that carries the light of a part without an appearance of its own: it looks as the part did. */
export const plainGlowAppearance = (language: Language) => ({ name: PLAIN_GLOW_NAMES[language], baseColor: PLAIN_LOOK.color, metalness: PLAIN_LOOK.metalness, roughness: PLAIN_LOOK.roughness, source: "custom" as const });

/** True for an appearance that was made only to carry a light (with or without it now): it goes again when nothing uses it. */
export function isPlainGlow(a: Pick<Appearance, "name" | "baseColor" | "metalness" | "roughness" | "source" | "libraryId" | "texture" | "clearcoat">): boolean {
  return (
    a.source === "custom" &&
    a.libraryId === undefined &&
    a.texture === undefined &&
    a.clearcoat === undefined &&
    a.baseColor.toLowerCase() === PLAIN_LOOK.color &&
    a.metalness === PLAIN_LOOK.metalness &&
    a.roughness === PLAIN_LOOK.roughness &&
    Object.values(PLAIN_GLOW_NAMES).includes(a.name)
  );
}
