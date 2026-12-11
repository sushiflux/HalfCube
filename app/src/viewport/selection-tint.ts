// The tint over a hovered or selected face or body: a translucent fill in the hover or selection colour. At the theme's plain opacity it is easy to
// miss on a light body (the selection blue over light grey changes the brightness by a few per cent), so the tint is chosen per body from the colour
// the body is seen in: where the plain tint already stands out it stays as it is (a dark body keeps its light tint, nothing is covered up); where it
// does not, the fill gets stronger, and where even a full fill of the hover or selection colour is too close to the body's brightness (the light
// cyan of a dark theme over a white body) the fill is the same hue darkened or lightened until it can be told apart. Pure functions, tested in Node:
// they work on colours and use the blend the view really makes (in linear light, measured on its pictures) and the same contrast figure as the checks.
import { contrastRatio, luminance, parseHex } from "../theme/contrast.ts";
import { RIM_DARK, RIM_LIGHT } from "../theme/rim-colours.ts";
import { litColour } from "./selection-rim.ts";

/** What a kind of mark asks of its tint, as the contrast of the tinted face against the same face untinted. */
export interface TintRule {
  /** A plain tint that already reaches this is left alone. */
  good: number;
  /** What a stronger tint aims for. */
  target: number;
  /** The most opaque the fill may get. */
  cap: number;
}

export const TINT_RULES: Readonly<Record<"selection" | "hover", TintRule>> = {
  selection: { good: 2, target: 3.15, cap: 0.8 },
  hover: { good: 1.5, target: 2.1, cap: 0.6 },
};

/** The lighting level of the face a tint is judged on: a face turned towards the viewer, lit from above (the top of a part in the usual views). */
const FACE_LEVEL = 0.7;
/** How far a metal's faces are lifted towards white: the studio they reflect is brighter than the colour of the metal suggests. */
const METAL_LIFT = 0.45;
/** The darkening or lightening steps of the fill colour (share mixed with black or white). */
const SHIFTS: readonly number[] = [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9];
const OPACITY_STEP = 0.02;
/** A face darker than this (relative luminance) is a dark body: the tint is judged more mildly and kept thinner there, so it never covers the body up. */
const DARK_FACE = 0.12;
const DARK_GOOD_SHARE = 0.65;
const DARK_TARGET_SHARE = 0.67;
const DARK_CAP = 0.45;

function toHex(rgb: readonly number[]): string {
  return `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
}

/** `a` mixed with `b` by the share `t` of `b`, in the encoded colour (what a fill of opacity t over a surface gives). */
export function mixColours(a: string, b: string, t: number): string {
  const x = parseHex(a);
  const y = parseHex(b);
  return toHex(x.map((v, i) => v * (1 - t) + y[i]! * t));
}

const toLinear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number): number => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** A fill of `ink` at `opacity` over `face`, as the view blends it: in linear light (the pictures of the view show exactly this). */
export function blendOver(face: string, ink: string, opacity: number): string {
  const f = parseHex(face);
  const i = parseHex(ink);
  return toHex(f.map((v, k) => fromLinear(toLinear(v) * (1 - opacity) + toLinear(i[k]!) * opacity)));
}

/** The colour a face of a body of this colour and metalness is seen in, as far as the tint is concerned. */
export function seenColour(bodyColour: string, metalness = 0): string {
  const lit = litColour(bodyColour, FACE_LEVEL);
  return metalness > 0 ? mixColours(lit, RIM_LIGHT, METAL_LIFT * Math.min(1, metalness)) : lit;
}

export interface TintChoice {
  /** The colour of the fill. */
  color: string;
  opacity: number;
  /** The contrast of the tinted face against the untinted one. */
  contrast: number;
}

/**
 * The fill for a hovered or selected face: `ink` is the hover or selection colour, `base` its plain opacity in the theme. The plain tint is kept
 * when it already reaches `rule.good`; otherwise the least change that reaches `rule.target` is taken (first the opacity of the ink itself, then
 * the ink darkened or lightened, whichever direction can get further from the face), and when nothing reaches it the strongest one found.
 */
export function chooseTint(ink: string, base: number, bodyColour: string, metalness: number, wanted: TintRule, seen = false): TintChoice {
  // `seen`: bodyColour is already the colour on the screen (a translucent preview over the view colour), not a body colour to be lit.
  const face = seen ? bodyColour : seenColour(bodyColour, metalness);
  const rule: TintRule = luminance(face) < DARK_FACE ? { good: wanted.good * DARK_GOOD_SHARE, target: wanted.target * DARK_TARGET_SHARE, cap: Math.min(wanted.cap, DARK_CAP) } : wanted;
  const contrastOf = (color: string, opacity: number): number => contrastRatio(blendOver(face, color, opacity), face);
  const plain = contrastOf(ink, base);
  if (plain >= rule.good || base >= rule.cap) return { color: ink, opacity: base, contrast: plain };
  // Towards the near-black or the white of the rim colours, whichever separates a full fill from the face better.
  const towards = contrastOf(RIM_DARK, rule.cap) >= contrastOf(RIM_LIGHT, rule.cap) ? RIM_DARK : RIM_LIGHT;
  let best: TintChoice = { color: ink, opacity: base, contrast: plain };
  for (const shift of SHIFTS) {
    const color = shift === 0 ? ink : mixColours(ink, towards, shift);
    for (let opacity = base; opacity <= rule.cap + 1e-9; opacity += OPACITY_STEP) {
      const o = Math.min(rule.cap, Math.round(opacity * 100) / 100);
      const contrast = contrastOf(color, o);
      if (contrast >= rule.target) return { color, opacity: o, contrast };
      if (contrast > best.contrast) best = { color, opacity: o, contrast };
    }
  }
  return best;
}
