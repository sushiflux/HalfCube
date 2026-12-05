// Symbols of the sketch "Ändern" tools (corner, cut, offset and transform families), of the parameter dialog and of the linked offset
// dimension. Own drawings in the 24 px grid, same two-tone scheme and the same scale as sketch-create.ts (../glyph-scale.ts, decision E117):
// what the tool creates or changes is drawn in the function accent var(--c-fn), the geometry that stays is neutral, helper geometry (the
// removed piece, a direction, the angle) is the finest neutral line, the points the user sets are small filled neutral dots. Dots appear only
// where the point carries the meaning of the tool (the joined ends of the blend, the base point of the scale, the ends of the ellipse arc).
// Every family has one base drawing; the variants differ by what they do (chamfer: equal legs / distance with angle arc / two different legs).
//
// The straight strokes lie on the middle of a pixel of the 22 px toolbar raster (pc(k) of ../glyph-scale.ts), so they stay sharp at 100 %
// display scaling; lengths that belong together are whole pixels (CL, MV.w, ...).
//
// The drawing pointer shows each tool symbol again in one colour at 13 px (SketchCursor.tsx): outlines carry fill "none" in their own
// attributes and everything without it is a filled dot, so every sketch node here is flat (no groups) and follows that rule.
// fnParameters is a toolbar function of the Körper and Skizze tabs. Unlike the other fn... symbols it carries no isometric body: it is the
// formula f(x) as filled letter outlines (no strokes), only the f in the function accent.
import { fnParametersOutlines } from "../fn-parameters.generated.ts";
import type { GlyphNode, GlyphSet } from "../glyph-data.ts";
import { dashFit, dot, FN, fdot, given, help, made, pc, ring } from "../glyph-scale.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    toolSketchFillet: true;
    toolSketchChamfer: true;
    toolSketchChamferDA: true;
    toolSketchChamfer2D: true;
    toolTrim: true;
    toolExtend: true;
    toolBreak: true;
    toolOffset: true;
    toolBlend: true;
    toolSketchMove: true;
    toolSketchScale: true;
    toolPatternEdit: true;
    toolEllipseArc: true;
    toolSketchCopy: true;
    fnParameters: true;
    conOffset: true;
  }
}

const num = (v: number): string => String(Math.round(v * 100) / 100);
const at = (x: number, y: number): string => `${num(x)} ${num(y)}`;
/** A closed square or rectangle with its upper left corner at (x, y). */
const rectPath = (x: number, y: number, w: number, h: number): string => `M${at(x, y)}H${num(x + w)}V${num(y + h)}H${num(x)}Z`;
/** The four sides of a square as separate pieces, so a dash pattern starts and ends with a dash on every side. */
const sidesPath = (x: number, y: number, s: number): string =>
  `M${at(x, y)}H${num(x + s)}M${at(x + s, y)}V${num(y + s)}M${at(x + s, y + s)}H${num(x)}M${at(x, y + s)}V${num(y)}`;
const BUTT = { strokeLinecap: "butt" } as const;

// ---- Corners: two lines that meet in the lower left corner, legs on pixel middles ----
const CORNER = { x: pc(4), bottom: pc(18), top: pc(3), right: pc(18), cut: pc(11) - pc(4) };
/** The L of fillet and equal chamfer: the vertical leg, the cut (given by `cut`), the horizontal leg; the cut is 7 pixels on both legs. */
const corner = (cut: GlyphNode): GlyphNode[] => [
  given(`M${at(CORNER.x, CORNER.top)}V${num(CORNER.bottom - CORNER.cut)}`),
  cut,
  given(`M${at(CORNER.x + CORNER.cut, CORNER.bottom)}H${num(CORNER.right)}`),
];
/** The L with unequal legs: the cut runs from (x, upperY) on the vertical leg to (lowerX, bottom) on the horizontal one. */
const cornerUnequal = (upperY: number, lowerX: number): GlyphNode[] => [
  given(`M${at(CORNER.x, CORNER.top)}V${num(upperY)}`),
  made(`M${at(CORNER.x, upperY)}L${at(lowerX, CORNER.bottom)}`),
  given(`M${at(lowerX, CORNER.bottom)}H${num(CORNER.right)}`),
];

// Distance and angle: the remaining bottom leg runs from the right to the corner point C, the cut leaves C up to the left; the angle between the
// bottom line (its removed continuation to the left is the thin dashed line) and the cut is the thin arc around C.
const DA = { y: pc(10), cx: pc(13), r: 8.5, dashGap: 1.3, dash: 1.3, dashes: 4 };
const daAngle = Math.atan2(CORNER.bottom - DA.y, DA.cx - CORNER.x);
const daArcStart = [DA.cx - DA.r, CORNER.bottom] as const;
const daArcEnd = [DA.cx - DA.r * Math.cos(daAngle), CORNER.bottom - DA.r * Math.sin(daAngle)] as const;
const daDashEnd = daArcStart[0] - DA.dashGap;

// ---- Trim: two vertical cutting lines, the stubs that are made outside them, upright scissors with the dashed trace through them ----
const TRIM = { y: pc(11), left: pc(3), right: pc(18), top: pc(3), bottom: pc(18), dash: 1.6, dashes: 5 };
/** Scissors standing upright: the offset of a ring handle from the pivot (sideways a, down b), the ring radius and the height of the blade tips above the pivot. */
const SCISSORS = { a: 3, b: 5, ring: 1.6, tip: 7.4 };
/** The two blades cross at the pivot; the ring on one side belongs to the blade that ends on the other side. */
const scissors = (px: number, py: number): GlyphNode[] => {
  const len = Math.hypot(SCISSORS.a, SCISSORS.b);
  return ([-1, 1] as const).flatMap((side) => {
    const rx = px + side * SCISSORS.a;
    const ry = py + SCISSORS.b;
    const bladeStart = at(rx - (side * SCISSORS.ring * SCISSORS.a) / len, ry - (SCISSORS.ring * SCISSORS.b) / len);
    const bladeTip = at(px - ((side * SCISSORS.a) / SCISSORS.b) * SCISSORS.tip, py - SCISSORS.tip);
    return [given(`M${bladeStart}L${bladeTip}`), ring("given", rx, ry, SCISSORS.ring)];
  });
};
/** The dashed trace of the removed piece runs from the inner edge of one cutting line to the inner edge of the other (dash at both ends). */
const traceFrom = TRIM.left + 0.5;
const traceTo = TRIM.right - 0.5;

// ---- Extend: the boundary is long and the extension meets it in the middle of its length; its end lies exactly on the boundary's centre line ----
const EXT = { bx: pc(17), x0: pc(3), y0: pc(16), xm: pc(10), ym: pc(12), yEnd: pc(8) };

// ---- Offset: two concentric bends on pixel middles, 5 pixels apart (the copy outside, in the accent) ----
const OFF = { out: pc(1), inn: pc(6), c: pc(11), b: pc(18) };
/** One bend: from the foot (x, b) up to the centre height, a quarter arc, then right to the end. */
const bend = (x: number): string => `M${at(x, OFF.b)}V${num(OFF.c)}A${num(OFF.c - x)} ${num(OFF.c - x)} 0 0 1 ${at(OFF.c, x)}H${num(OFF.b)}`;
/** Offset tool and offset dimension share it: the original bend stays neutral, only the copy takes the accent (the identifying part, E116). */
const offsetNodes = (): GlyphNode[] => [given(bend(OFF.inn)), made(bend(OFF.out))];

// ---- Transform: two squares of 7 pixels that share a corner ----
const MV = { a: pc(4), m: pc(11), w: pc(11) - pc(4), dash: 1.5, dashes: 3, arrow: 3.45, head: 2.5 };
const arrowTip = [MV.m + MV.arrow, MV.m - MV.arrow] as const;
const arrowTail = [MV.m - MV.arrow, MV.m + MV.arrow] as const;
// Scale: the big square in the accent, the original (small, dashed) in the corner of the base point; the two sides it shares with the big square lie under it.
const SCALE = { x: pc(3), b: pc(18), big: pc(16) - pc(3), small: pc(9) - pc(3), dash: 1.5, dashes: 5 };

// ---- Ellipse arc: the kept half in the accent, the rest as a row of fine dots, equally spaced from end point to end point ----
const ARC = { cy: pc(10), x0: pc(2), x1: pc(19), ry: pc(15) - pc(10), dots: 8, dotLength: 0.1 };
const arcRx = (ARC.x1 - ARC.x0) / 2;
/** Length of the half ellipse (numerical, 400 steps). */
const halfEllipseLength = (): number => {
  let length = 0;
  let px = arcRx;
  let py = 0;
  for (let i = 1; i <= 400; i++) {
    const t = (Math.PI * i) / 400;
    const x = arcRx * Math.cos(t);
    const y = ARC.ry * Math.sin(t);
    length += Math.hypot(x - px, y - py);
    px = x;
    py = y;
  }
  return length;
};
const arcHalf = (from: number, to: number): string => `M${at(from, ARC.cy)}A${num(arcRx)} ${num(ARC.ry)} 0 0 1 ${at(to, ARC.cy)}`;

// ---- Edit a pattern: three squares of 4 pixels (the first stays, the other two are the pattern), the spacing as a thin dimension ----
const PAT = { s: pc(7) - pc(3), top: pc(3), dim: pc(15), tickTop: pc(13), tickBottom: pc(17) };

// ---- Parameter dialog: the formula f(x), set like a typeset formula (decision E120) ----
/** One character of the formula: a filled area without stroke, so its thin hairlines come only from the outline of the letter itself. */
const letter = (d: string, fill: string): GlyphNode => ({ t: "path", a: { d }, s: { fill, stroke: "none" } });

const sketchModify = {
  // Corner family: the part the tool makes (round corner, cut) is accent, the legs stay neutral.
  toolSketchFillet: corner(made(`M${at(CORNER.x, CORNER.bottom - CORNER.cut)}A${num(CORNER.cut)} ${num(CORNER.cut)} 0 0 0 ${at(CORNER.x + CORNER.cut, CORNER.bottom)}`)),
  toolSketchChamfer: corner(made(`M${at(CORNER.x, CORNER.bottom - CORNER.cut)}L${at(CORNER.x + CORNER.cut, CORNER.bottom)}`)),
  toolSketchChamferDA: [
    given(`M${at(CORNER.x, CORNER.top)}V${num(DA.y)}`),
    made(`M${at(CORNER.x, DA.y)}L${at(DA.cx, CORNER.bottom)}`),
    given(`M${at(DA.cx, CORNER.bottom)}H${num(CORNER.right)}`),
    help(`M${at(DA.cx, CORNER.bottom)}H${num(daDashEnd)}`, dashFit(DA.cx - daDashEnd, DA.dash, DA.dashes), BUTT),
    help(`M${at(...daArcStart)}A${DA.r} ${DA.r} 0 0 1 ${at(...daArcEnd)}`),
  ],
  // Two distances: unequal legs show the two distances; no points.
  toolSketchChamfer2D: cornerUnequal(pc(8), pc(9)),

  // Cut family. Trim: the lines that cut stay neutral, the stubs that are made outside them are accent, between them the upright scissors with the dashed trace
  // of the removed piece through them.
  toolTrim: [
    given(`M${at(TRIM.left, TRIM.top)}V${num(TRIM.bottom)}`),
    given(`M${at(TRIM.right, TRIM.top)}V${num(TRIM.bottom)}`),
    made(`M${at(pc(0), TRIM.y)}H${num(TRIM.left)}`, BUTT),
    made(`M${at(TRIM.right, TRIM.y)}H${num(pc(21))}`, BUTT),
    help(`M${at(traceFrom, TRIM.y)}H${num(traceTo)}`, dashFit(traceTo - traceFrom, TRIM.dash, TRIM.dashes), BUTT),
    ...scissors((TRIM.left + TRIM.right) / 2, TRIM.y),
  ],
  // Extend: the long boundary and the line that grows up to it; the grown piece is accent and ends with a butt cap on the boundary's centre line.
  toolExtend: [
    given(`M${at(EXT.bx, pc(2))}V${num(pc(19))}`),
    given(`M${at(EXT.x0, EXT.y0)}L${at(EXT.xm, EXT.ym)}`),
    made(`M${at(EXT.xm, EXT.ym)}L${at(EXT.bx, EXT.yEnd)}`, BUTT),
  ],
  // Break: one curve becomes two; the gap with its two accent end points is the break.
  toolBreak: [given("M3.5 19L8.5 15.2"), given("M15.5 8.8L20.5 5"), fdot(9.5, 14.4), fdot(14.5, 9.6)],

  // Offset family: the original bend stays, the parallel copy at distance is accent. Blend joins two open ends by a smooth curve.
  toolOffset: offsetNodes(),
  toolBlend: [given("M3 18H8"), given("M16 6H21"), made("M8 18C13 18 11 6 16 6"), dot(8, 18), dot(16, 6)],

  // Transform family. Move: the dashed square is where it was, the accent square where it is now, a thin arrow between them.
  toolSketchMove: [
    help(sidesPath(MV.a, MV.m, MV.w), dashFit(MV.w, MV.dash, MV.dashes), BUTT),
    made(rectPath(MV.m, MV.a, MV.w, MV.w)),
    help(`M${at(...arrowTail)}L${at(...arrowTip)}M${at(arrowTip[0] - MV.head, arrowTip[1])}H${num(arrowTip[0])}V${num(arrowTip[1] + MV.head)}`),
  ],
  // Scale: the large square grows from the base point (the one dot, the base point carries the meaning); the original is dashed.
  toolSketchScale: [
    made(rectPath(SCALE.x, SCALE.b - SCALE.big, SCALE.big, SCALE.big)),
    help(
      `M${at(SCALE.x, SCALE.b - SCALE.small)}H${num(SCALE.x + SCALE.small)}V${num(SCALE.b)}`,
      dashFit(2 * SCALE.small, SCALE.dash, SCALE.dashes),
      BUTT,
    ),
    dot(SCALE.x, SCALE.b),
  ],
  // Copy: the original stays solid and neutral, the copy is accent (no dashed original, no arrow: that is move).
  toolSketchCopy: [given(rectPath(MV.a, MV.m, MV.w, MV.w)), made(rectPath(MV.m, MV.a, MV.w, MV.w))],
  // Ellipse arc: the half ellipse that is kept in accent, the rest of the ellipse as a row of fine dots, the two end points set.
  toolEllipseArc: [
    made(arcHalf(ARC.x0, ARC.x1)),
    help(arcHalf(ARC.x1, ARC.x0), `${num(ARC.dotLength)} ${num(halfEllipseLength() / ARC.dots - ARC.dotLength)}`),
    dot(ARC.x0, ARC.cy),
    dot(ARC.x1, ARC.cy),
  ],
  // Edit a pattern: three copies in a row, the spacing is a thin dimension.
  toolPatternEdit: [
    given(rectPath(pc(3), PAT.top, PAT.s, PAT.s)),
    made(rectPath(pc(9), PAT.top, PAT.s, PAT.s)),
    made(rectPath(pc(15), PAT.top, PAT.s, PAT.s)),
    help(`M${at(pc(3), PAT.dim)}H${num(pc(19))}M${at(pc(3), PAT.tickTop)}V${num(PAT.tickBottom)}M${at(pc(19), PAT.tickTop)}V${num(PAT.tickBottom)}`),
  ],

  // Parameter dialog: f(x) as typeset, the unchanged outlines of the fonts (fn-parameters.generated.ts). Only the f is the function accent, the
  // parentheses and the x stay neutral (the identifying part, E116). No frame, no box, no background, no body: this symbol is the one exception
  // to the small isometric body of the other fn... symbols (E58).
  fnParameters: [
    letter(fnParametersOutlines.f, FN),
    letter(fnParametersOutlines.open, "currentColor"),
    letter(fnParametersOutlines.x, "currentColor"),
    letter(fnParametersOutlines.close, "currentColor"),
  ],

  // Dimension of the linked offset: the same drawing as the tool; the original bend is neutral, only the copy (outer) line is accent.
  conOffset: offsetNodes(),
} as const satisfies GlyphSet;

export default sketchModify;
