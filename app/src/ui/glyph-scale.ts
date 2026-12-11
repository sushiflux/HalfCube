// One stroke and point scale for every sketch tool symbol (glyphs/sketch-create.ts, glyphs/sketch-modify.ts and the three base tools in
// glyph-data.ts), so the whole family keeps the same weight. Values are units of the 24 px grid; the toolbar draws a symbol at 22 px, so
// one unit is about 0.92 px. Decision E117 (2026-12-02): everything thinner.
//
// The roles, never to be mixed:
//   made   what the tool creates or changes, in the function accent var(--c-fn)
//   given  geometry that stays (a tangent partner, the original), neutral, a little finer than the created line
//   help   helper geometry (axis, radius, construction circle, dashed trace), neutral, the finest
//   dot    a point the user sets: a filled neutral dot
//   fdot   a point that is the tool's result: a filled dot in the function accent
// This file is not a set of symbols (it lives next to glyph-data.ts, not in glyphs/).
import type { GlyphNode } from "./glyph-data.ts";

export const SKETCH_STROKE = { made: 1.25, given: 1, help: 0.75 } as const;
export const SKETCH_DOT = { set: 1.15, result: 1.5 } as const;

export const FN = "var(--c-fn,currentColor)";
const LINE = { fill: "none", strokeLinecap: "round", strokeLinejoin: "round" } as const;

const num = (v: number): string => String(Math.round(v * 100) / 100);

type Extra = Record<string, string>;

const stroke = (d: string, width: number, color: string, extra: Extra): GlyphNode => ({
  t: "path",
  a: { ...LINE, strokeWidth: num(width), d, ...extra },
  s: { stroke: color },
});

/** What the tool creates: an outline in the function accent. */
export const made = (d: string, extra: Extra = {}): GlyphNode => stroke(d, SKETCH_STROKE.made, FN, extra);
/** Geometry that stays as it is: a neutral outline, finer than the created one. */
export const given = (d: string, extra: Extra = {}): GlyphNode => stroke(d, SKETCH_STROKE.given, "currentColor", extra);
/** Helper geometry: the finest neutral line; dashed when `dash` is given. */
export const help = (d: string, dash?: string, extra: Extra = {}): GlyphNode =>
  stroke(d, SKETCH_STROKE.help, "currentColor", { ...(dash ? { strokeDasharray: dash } : {}), ...extra });
/** A neutral stroke of a constraint symbol that has no accent part: as heavy as a created line. */
export const sym = (d: string, extra: Extra = {}): GlyphNode => stroke(d, SKETCH_STROKE.made, "currentColor", extra);

/** A point the user sets: a filled neutral dot. */
export const dot = (cx: number, cy: number, r: number = SKETCH_DOT.set): GlyphNode => ({
  t: "circle",
  a: { cx: num(cx), cy: num(cy), r: num(r) },
  s: { fill: "currentColor", stroke: "none" },
});
/** A point that is the tool's result: a filled dot in the function accent. */
export const fdot = (cx: number, cy: number, r: number = SKETCH_DOT.result): GlyphNode => ({
  t: "circle",
  a: { cx: num(cx), cy: num(cy), r: num(r) },
  s: { fill: FN, stroke: "none" },
});

// ---- Constraint symbols (E116): two-tone, but the accent is the constraint accent --c-constraint-accent, not the function accent ----
// Only the part that identifies the constraint takes it; the rest stays neutral (given / help). Same widths as the created line (made) and
// the same point size as a tool's result, so the scale above holds for every symbol.
export const CA = "var(--c-constraint-accent,currentColor)";
/** The identifying stroke of a constraint symbol: an outline in the constraint accent, as heavy as a created line. */
export const acc = (d: string, extra: Extra = {}): GlyphNode => stroke(d, SKETCH_STROKE.made, CA, extra);
/** The identifying point of a constraint symbol (only where the point itself is the meaning): a thin filled dot in the constraint accent. */
export const accDot = (cx: number, cy: number, r: number = SKETCH_DOT.result): GlyphNode => ({
  t: "circle",
  a: { cx: num(cx), cy: num(cy), r: num(r) },
  s: { fill: CA, stroke: "none" },
});
/** An outlined circle in the constraint accent. */
export const accRing = (cx: number, cy: number, r: number, dash?: string): GlyphNode => ({
  t: "circle",
  a: { ...LINE, cx: num(cx), cy: num(cy), r: num(r), strokeWidth: num(SKETCH_STROKE.made), ...(dash ? { strokeDasharray: dash } : {}) },
  s: { stroke: CA },
});

// ---- Symbols with fixed colours of their own ----
// Two symbols leave the single function colour on purpose, each through tokens that are the same in every theme (theme/themes.ts, symbolColours):
// the overlap symbol paints the strip both bodies share in --c-overlap, and the appearance symbol shows four real paint colours (--c-pal-*), each dab
// with a thin rim in a darker (in dark mode lighter) tone of its colour (--c-pal-*-rim), so the yellow stays visible on a light surface.
export const OV = "var(--c-overlap,currentColor)";
export const PALETTE_COLOURS = ["red", "yellow", "green", "blue"] as const;
export type PaletteColour = (typeof PALETTE_COLOURS)[number];
/** The fill of a paint dab. */
export const palFill = (colour: PaletteColour): string => `var(--c-pal-${colour},currentColor)`;
/** The thin rim of a paint dab. */
export const palRim = (colour: PaletteColour): string => `var(--c-pal-${colour}-rim,currentColor)`;

export type CircleRole = "made" | "given" | "help";
const ROLE_COLOR: Record<CircleRole, string> = { made: FN, given: "currentColor", help: "currentColor" };
/** An outlined circle in one of the three roles. */
export const ring = (role: CircleRole, cx: number, cy: number, r: number, dash?: string): GlyphNode => ({
  t: "circle",
  a: { ...LINE, cx: num(cx), cy: num(cy), r: num(r), strokeWidth: num(SKETCH_STROKE[role]), ...(dash ? { strokeDasharray: dash } : {}) },
  s: { stroke: ROLE_COLOR[role] },
});
/** An outlined rectangle in one of the three roles (`rx` rounds the corners). */
export const box = (role: CircleRole, x: number, y: number, w: number, h: number, dash?: string, rx = 0): GlyphNode => ({
  t: "rect",
  a: { ...LINE, x: num(x), y: num(y), width: num(w), height: num(h), ...(rx ? { rx: num(rx) } : {}), strokeWidth: num(SKETCH_STROKE[role]), ...(dash ? { strokeDasharray: dash } : {}) },
  s: { stroke: ROLE_COLOR[role] },
});

/** Distance between the centre lines of two touching strokes of the given roles when their edges just meet (no gap, no overlap). */
export const touching = (a: CircleRole, b: CircleRole): number => (SKETCH_STROKE[a] + SKETCH_STROKE[b]) / 2;

/**
 * A dash pattern with `count` dashes of length `dash` that fill `length` exactly, dash at both ends (butt caps), so a dashed line
 * ends on a full dash and its two halves look the same. An odd `count` puts a dash in the middle.
 */
export const dashFit = (length: number, dash: number, count: number): string => `${num(dash)} ${num((length - count * dash) / (count - 1))}`;
/** The same for a full circle: `count` dashes around radius `r`. */
export const dashRing = (r: number, dash: number, count: number): string => `${num(dash)} ${num((2 * Math.PI * r) / count - dash)}`;

// ---- Sharpness at the toolbar size ----
// The toolbar draws a symbol at 22 px, so one grid unit is 22/24 px and the middle of the grid (12) lies between two pixels. A line of
// about one pixel that sits there is spread over two pixels and loses half its contrast (measured: the accent of a centred axis fell to
// about 2:1 at 100 % display scaling). Lines that should stay sharp at 100 % are therefore placed on the middle of a pixel of the 22 px
// raster. At other scalings or sizes this is only a half pixel offset, nothing to see.
/** Grid units per pixel at the toolbar size. */
export const UNIT_PER_PX = 24 / 22;
/** The grid position of the middle of pixel `k` of the 22 px raster (k = 0 ... 21), so a line there is sharp at 100 % scaling. */
export const pc = (k: number): number => Math.round((k + 0.5) * UNIT_PER_PX * 100) / 100;
/** Half a pixel in grid units: shifts a line from the grid middle (between two pixels) onto the middle of a pixel. */
export const HALF_PX = Math.round((UNIT_PER_PX / 2) * 100) / 100;

/** The same drawing moved by (dx, dy) grid units, a shift of the whole symbol (it changes no shape and no relation inside it). */
export const nudge = (nodes: readonly GlyphNode[], dx: number, dy: number): GlyphNode[] =>
  nodes.map((node) => ({ ...node, a: { ...node.a, transform: `translate(${num(dx)} ${num(dy)})` } }));
