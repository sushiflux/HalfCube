// The look of what is hovered or selected on a body: the tint over the faces and the lines along their edges, with a narrow rim around each line
// that is black or white, whichever keeps the line apart from the body's colour. A line in the selection colour alone cannot be read on every body
// colour (blue on brass, red on copper, dark blue on black), so the rim is picked per body from its colour. Pure functions, tested in Node: they
// work on colours, and the contrast figures of the tests are the same numbers the view uses.
import { contrastRatio, parseHex } from "../theme/contrast.ts";
import { RIM_DARK, RIM_LIGHT } from "../theme/rim-colours.ts";

export { RIM_DARK, RIM_LIGHT };

/** Pixels the rim adds on each side of a line. */
export const RIM_PX = 1;

/** The contrast a hovered or selected line must keep against the body it lies on (the rule of the other graphic marks). */
export const MIN_VISIBLE_CONTRAST = 3;

/**
 * The lighting of a face as three brightness levels of one body colour: in shade, facing the viewer, and in the light with a highlight. The
 * view lights faces by their normal, so a line along an edge meets all three; it must be readable against every one of them.
 */
const LEVELS: readonly number[] = [0.1, 0.5, 0.95];

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

/** The colour a body of colour `colour` has on a face of lighting level `level` (0 in shade to 1 in the light). */
export function litColour(colour: string, level: number): string {
  const rgb = parseHex(colour);
  const f = 0.5 + 0.55 * level;
  const lit = rgb.map((v) => Math.min(255, v * f));
  if (level <= 0.8) return toHex(lit);
  const mix = (level - 0.8) * 0.45;
  return toHex(lit.map((v) => v + (255 - v) * mix));
}

/** The three face colours of a body colour that a line must stand out from. */
export const faceColours = (colour: string): string[] => LEVELS.map((level) => litColour(colour, level));

/** The smallest contrast of `line` to the three face colours of `body`. */
export function contrastToBody(line: string, body: string): number {
  return Math.min(...faceColours(body).map((face) => contrastRatio(line, face)));
}

/** How well a rim of colour `rim` holds a line of colour `line` apart from a body: the smaller of the rim to the line and the rim to the body. */
export function rimContrast(rim: string, line: string, body: string): number {
  return Math.min(contrastRatio(rim, line), contrastToBody(rim, body));
}

/** The rim colour for a line on a body: black or white, whichever has the better rimContrast (black on a tie). */
export function rimColour(line: string, body: string): string {
  return rimContrast(RIM_LIGHT, line, body) > rimContrast(RIM_DARK, line, body) ? RIM_LIGHT : RIM_DARK;
}

/** One ring around a hovered or selected line: its colour and the pixels it adds to the line's width (both sides together). */
export interface Rim {
  color: string;
  extraWidth: number;
}

/** What a line gets: the rings from the widest (drawn first, lowest) to the narrowest, and how readable the line is with them. */
export interface RimChoice {
  rims: readonly Rim[];
  /** The contrast the line holds against the body with these rims, worst case over the three face colours. */
  contrast: number;
  /** True when one ring was not enough and the line has two (the inner one apart from the line, the outer one the opposite colour). */
  double: boolean;
}

const opposite = (rim: string): string => (rim === RIM_LIGHT ? RIM_DARK : RIM_LIGHT);

/**
 * How well two rings, the inner one next to the line and the outer one beside it, mark a line off a body: the line against the inner ring, and
 * on every face colour at least one of the two rings against it (they are black and white, so one of them always stands out from any surface).
 */
function doubleContrast(inner: string, line: string, body: string): number {
  const outer = opposite(inner);
  const worstFace = Math.min(...faceColours(body).map((face) => Math.max(contrastRatio(inner, face), contrastRatio(outer, face))));
  return Math.min(contrastRatio(inner, line), worstFace);
}

/**
 * The rim of a hovered or selected line of colour `line` on a body of colour `body` (a body without a colour of its own passes the theme's body
 * colour). One ring, black or white by rimColour, when it holds the line at MIN_VISIBLE_CONTRAST on every face colour; where no single ring can
 * (a mid-tone body, whose shade needs a light ring and whose highlight a dark one) two rings: the inner one the better partner of the line and
 * the outer one the opposite colour, which hold it at the least contrast of black against white.
 */
export function chooseRims(line: string, body: string): RimChoice {
  const single = rimColour(line, body);
  const singleContrast = rimContrast(single, line, body);
  if (singleContrast >= MIN_VISIBLE_CONTRAST) return { rims: [{ color: single, extraWidth: RIM_PX * 2 }], contrast: singleContrast, double: false };
  const inner = contrastRatio(RIM_LIGHT, line) >= contrastRatio(RIM_DARK, line) ? RIM_LIGHT : RIM_DARK;
  return { rims: [{ color: opposite(inner), extraWidth: RIM_PX * 4 }, { color: inner, extraWidth: RIM_PX * 2 }], contrast: doubleContrast(inner, line, body), double: true };
}

/** How readable a hovered or selected line is on a body once it has its rim (see chooseRims). 3 and more is readable. */
export const visibleContrast = (line: string, body: string): number => chooseRims(line, body).contrast;
