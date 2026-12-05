// Symbols of the sketch constraints that came (own drawings, 24 px grid, two-tone after decision E116, scale after E117 and E119):
// only the part that identifies the constraint is drawn in the constraint accent var(--c-constraint-accent), everything else stays neutral,
// and a point is drawn only where the point itself is the meaning (never as decoration), always thin. Stroke and point sizes live in
// ../glyph-scale.ts.
//
// Two groups of names:
//   cXxx    the symbol of a constraint tool in the toolbar (cTangent, cMidpoint, cConcentric, cCollinear, cSymmetric, cCurvature, cAuto)
//   conXxx  the symbol at the geometry and in the timeline (conCurvature, conPolygon; conTangent ... conSymmetric stay in sketch-create.ts)
// A tool and its constraint use the same drawing, so the five older kinds point at the nodes of sketch-create.ts instead of drawing them twice.
// The shapes follow mockup round 2, variant A "Akzentstrich"; drawn here without a template (own drawings): cAuto and conPolygon.
import type { GlyphSet } from "../glyph-data.ts";
import { acc, given, pc, ring } from "../glyph-scale.ts";
import sketchCreate from "./sketch-create.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    cTangent: true;
    cMidpoint: true;
    cConcentric: true;
    cCollinear: true;
    cSymmetric: true;
    cCurvature: true;
    cAuto: true;
    conCurvature: true;
    conPolygon: true;
  }
}

const num = (v: number): string => String(Math.round(v * 100) / 100);

// Curvature: two quarter arcs of one circle that meet at the top; the arc on the left is the one that stays (neutral), the one on the right
// is the one the constraint matches to it (accent). The change of colour at the seam is the transition, no point and no helper line.
const curvature = [given("M3 17A9 9 0 0 1 12 8"), acc("M12 8A9 9 0 0 1 21 17")] as const;

// Polygon: a regular hexagon whose corners lie on the helper circle (the constraint is "corners on the circle, equal sides"). The hexagon is
// the identifying part, the circle is neutral and the finest line; the circle runs through the corners, so it needs no point to show the centre.
const POLY_R = 9;
const polyCorner = (i: number): string => {
  const a = ((-90 + 60 * i) * Math.PI) / 180;
  return `${num(12 + POLY_R * Math.cos(a))} ${num(12 + POLY_R * Math.sin(a))}`;
};
const hexagon = `M${Array.from({ length: 6 }, (_, i) => polyCorner(i)).join("L")}Z`;

// Automatic constraints: a neutral corner (two lines at a right angle: the sketch that gets its constraints) and a four-pointed sparkle in the
// accent (the "by itself"). Own drawing, no point; the sparkle is an outline made of four curved sides.
const SPARK = { cx: 16.5, cy: 8.5, r: 5 };
const spark =
  `M${SPARK.cx} ${num(SPARK.cy - SPARK.r)}Q${num(SPARK.cx + 0.3)} ${num(SPARK.cy - 0.3)} ${num(SPARK.cx + SPARK.r)} ${SPARK.cy}` +
  `Q${num(SPARK.cx + 0.3)} ${num(SPARK.cy + 0.3)} ${SPARK.cx} ${num(SPARK.cy + SPARK.r)}` +
  `Q${num(SPARK.cx - 0.3)} ${num(SPARK.cy + 0.3)} ${num(SPARK.cx - SPARK.r)} ${SPARK.cy}` +
  `Q${num(SPARK.cx - 0.3)} ${num(SPARK.cy - 0.3)} ${SPARK.cx} ${num(SPARK.cy - SPARK.r)}Z`;

const constraints = {
  cTangent: sketchCreate.conTangent,
  cMidpoint: sketchCreate.conMidpoint,
  cConcentric: sketchCreate.conConcentric,
  cCollinear: sketchCreate.conCollinear,
  cSymmetric: sketchCreate.conSymmetric,
  cCurvature: curvature,
  cAuto: [given(`M${pc(3)} 4V${pc(18)}H20`), acc(spark)],
  conCurvature: curvature,
  conPolygon: [ring("help", 12, 12, POLY_R), acc(hexagon)],
} as const satisfies GlyphSet;

export default constraints;
