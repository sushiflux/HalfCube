// Simulation of colour vision deficiency (CVD) and the colour difference after it, in plain Node (no browser), for the check of the theme
// "Farbsicher" (intern/recherche/farbsicher-simulation.md).
//
// Simulation: the matrices of Machado, Oliveira and Fernandes, "A Physiologically-based Model for Simulation of Color Vision Deficiency",
// IEEE Transactions on Visualization and Computer Graphics 15(6), 2009, pp. 1291-1298, severity 1.0 (full dichromacy), from Table 1 of
// https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html . They work on LINEAR RGB (the paper's model is built
// on cone responses), so a colour goes sRGB -> linear -> matrix -> clip to 0..1 -> sRGB. Chromium's own emulation
// (DevTools "Emulation.setEmulatedVisionDeficiency", used by the pictures of cvd-shots.spec.ts) is the same model with these matrices at
// three decimals (third_party/blink/renderer/core/css/vision_deficiency.cc) and applies them as an SVG feColorMatrix in linearRGB;
// the spec compares this module against real pixels of that emulation, so the two stay tied together.
//
// Colour difference: CIEDE2000 (Sharma, Wu and Dalal, 2005, "The CIEDE2000 Color-Difference Formula: Implementation Notes, Supplementary
// Test Data, and Mathematical Observations", Color Research and Application 30(1)), kLab = kC = kH = 1, D65 white, sRGB input.

export type Deficiency = "protan" | "deutan" | "tritan";
export const deficiencies: readonly Deficiency[] = ["protan", "deutan", "tritan"];

type Matrix = readonly [number, number, number, number, number, number, number, number, number];

/** Severity 1.0 of Table 1 (Protanomaly, Deuteranomaly, Tritanomaly), row-major, applied to linear RGB column vectors. */
export const MACHADO: Readonly<Record<Deficiency, Matrix>> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};

/** The same models as the values Chromium's emulation uses (three decimals), for the comparison against real pixels. */
export const CHROMIUM_VALUES: Readonly<Record<Deficiency, Matrix>> = {
  protan: [0.152, 1.053, -0.205, 0.115, 0.786, 0.099, -0.004, -0.048, 1.052],
  deutan: [0.367, 0.861, -0.228, 0.28, 0.673, 0.047, -0.012, 0.043, 0.969],
  tritan: [1.256, -0.077, -0.179, -0.078, 0.931, 0.148, 0.005, 0.691, 0.304],
};

/** The name of the deficiency in the DevTools protocol. */
export const emulationName: Readonly<Record<Deficiency, "protanopia" | "deuteranopia" | "tritanopia">> = {
  protan: "protanopia",
  deutan: "deuteranopia",
  tritan: "tritanopia",
};

export type Rgb = readonly [number, number, number];

export function parseHex(hex: string): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`Not a #rrggbb colour: "${hex}".`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;

const toLinear = (v: number): number => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
const fromLinear = (v: number): number => {
  const c = Math.max(0, Math.min(1, v));
  return 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);
};

/** What a colour looks like with the deficiency (sRGB in, sRGB out, not rounded). */
export function simulateRgb(rgb: Rgb, kind: Deficiency, matrices: Readonly<Record<Deficiency, Matrix>> = MACHADO): Rgb {
  const m = matrices[kind];
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  return [
    fromLinear(m[0] * r + m[1] * g + m[2] * b),
    fromLinear(m[3] * r + m[4] * g + m[5] * b),
    fromLinear(m[6] * r + m[7] * g + m[8] * b),
  ];
}

export const simulate = (hex: string, kind: Deficiency): string => toHex(simulateRgb(parseHex(hex), kind));

/** The grey that achromatopsia leaves: Chromium's matrix (0.213, 0.715, 0.072 per vision_deficiency.cc), applied like the others to linear RGB. */
export const achromat = (hex: string): string => {
  const [r, g, b] = parseHex(hex).map(toLinear) as [number, number, number];
  const y = fromLinear(0.213 * r + 0.715 * g + 0.072 * b);
  return toHex([y, y, y]);
};

// ---- CIEDE2000 ----------------------------------------------------------------------------------------------------------------------------

export type Lab = readonly [number, number, number];
const D65: Rgb = [0.95047, 1, 1.08883];

/** CIELAB (D65) of an sRGB colour. */
export function toLab(hex: string): Lab {
  const [r, g, b] = parseHex(hex).map(toLinear) as [number, number, number];
  const x = 0.4124564 * r + 0.3575761 * g + 0.1804375 * b;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = 0.0193339 * r + 0.119192 * g + 0.9503041 * b;
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const fx = f(x / D65[0]), fy = f(y / D65[1]), fz = f(z / D65[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

const rad = (deg: number): number => (deg * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

/** CIEDE2000 between two Lab colours (Sharma et al. 2005, kL = kC = kH = 1). */
export function deltaE2000Lab(l1: Lab, l2: Lab): number {
  const [L1, a1, b1] = l1;
  const [L2, a2, b2] = l2;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1, a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (b: number, a: number): number => (b === 0 && a === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360);
  const h1p = hp(b1, a1p), h2p = hp(b2, a2p);
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbarp = (L1 + L2) / 2;
  const Cbarp = (C1p + C2p) / 2;
  let hbarp: number;
  if (C1p * C2p === 0) hbarp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
  else hbarp = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
  const T = 1 - 0.17 * Math.cos(rad(hbarp - 30)) + 0.24 * Math.cos(rad(2 * hbarp)) + 0.32 * Math.cos(rad(3 * hbarp + 6)) - 0.2 * Math.cos(rad(4 * hbarp - 63));
  const dTheta = 30 * Math.exp(-(((hbarp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbarp ** 7 / (Cbarp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbarp - 50) ** 2) / Math.sqrt(20 + (Lbarp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbarp;
  const Sh = 1 + 0.015 * Cbarp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

/** CIEDE2000 between two sRGB colours. */
export const deltaE = (a: string, b: string): number => deltaE2000Lab(toLab(a), toLab(b));

/** The difference between two colours as seen with a deficiency. */
export const deltaESimulated = (a: string, b: string, kind: Deficiency): number => deltaE(simulate(a, kind), simulate(b, kind));

/** Below this CIEDE2000 value two colours count as hard to tell apart (the owner's brief: 10). */
export const HARD_TO_TELL = 10;

// ---- the report of a pair ------------------------------------------------------------------------------------------------------------------

export interface PairRow {
  group: string;
  /** What the pair is, in words. */
  label: string;
  a: { token: string; hex: string };
  b: { token: string; hex: string };
  /** CIEDE2000 with normal colour vision, then protan, deutan, tritan. */
  normal: number;
  protan: number;
  deutan: number;
  tritan: number;
  /** The worst of the three deficiencies. */
  worst: number;
  /** A second cue the pair has besides its colour (stroke pattern, width, fill, shape), "" when there is none. */
  cue: string;
}

export function pairRow(group: string, label: string, a: { token: string; hex: string }, b: { token: string; hex: string }, cue = ""): PairRow {
  const protan = deltaESimulated(a.hex, b.hex, "protan");
  const deutan = deltaESimulated(a.hex, b.hex, "deutan");
  const tritan = deltaESimulated(a.hex, b.hex, "tritan");
  return { group, label, a, b, normal: deltaE(a.hex, b.hex), protan, deutan, tritan, worst: Math.min(protan, deutan, tritan), cue };
}
