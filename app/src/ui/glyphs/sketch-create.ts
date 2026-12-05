// Symbols of the sketch "Erstellen" tools and of the new constraint kinds (own drawings, 24 px grid, same two-tone scheme as the sketch tools
// toolLine / toolRect / toolCircle): what the tool creates is drawn in the function accent var(--c-fn), the points the user sets are small
// filled neutral dots, helper geometry (construction circle, radius, axis) is the finest neutral line, geometry that stays (a tangent line)
// is neutral and finer than the created line. Stroke and point sizes live in ../glyph-scale.ts, one scale for every sketch symbol.
// Every family has one drawing and its variants differ by the construction they use (the clicked points, the centre, a helper circle).
//
// Where two strokes belong together they touch exactly: the stroke edges meet, never overlap and never leave a gap (circles at tangent
// lines, the circle of the outer polygon, the circle beside the tangent constraint). `touching()` gives the distance of the centre lines.
//
// The drawing pointer shows each tool symbol again in one colour at 13 px (SketchCursor.tsx): outlines carry fill "none" in their own
// attributes and everything without it is a filled dot, so every node here is flat (no groups) and follows that rule.
import type { GlyphSet } from "../glyph-data.ts";
import { acc, accDot, accRing, dashFit, dashRing, dot, fdot, given, HALF_PX, help, made, nudge, pc, ring, touching, SKETCH_STROKE } from "../glyph-scale.ts";

declare module "../glyph-data.ts" {
  interface ExtraGlyphNames {
    toolCenterline: true;
    toolLineMidpoint: true;
    toolRect3P: true;
    toolRectCenter: true;
    toolCircle2P: true;
    toolCircle3P: true;
    toolCircle2T: true;
    toolCircle3T: true;
    toolArc3P: true;
    toolArcCenter: true;
    toolArcTangent: true;
    toolPolygonOuter: true;
    toolPolygonInner: true;
    toolPolygonEdge: true;
    toolSlotCenters: true;
    toolSlotOverall: true;
    toolSlotCenterPoint: true;
    toolSlotArc3P: true;
    toolSlotArcCenter: true;
    toolEllipse: true;
    toolSplineFit: true;
    toolSplineCtrl: true;
    toolConic: true;
    toolPoint: true;
    toolText: true;
    toolSketchMirror: true;
    toolSketchPatternRect: true;
    toolSketchPatternCirc: true;
    conTangent: true;
    conMidpoint: true;
    conConcentric: true;
    conCollinear: true;
    conSymmetric: true;
  }
}

const num = (v: number): string => String(Math.round(v * 100) / 100);
const DASH = "2 2";
const MADE_GIVEN = touching("made", "given");

/** A closed regular polygon with `k` corners on a circle of radius `r`, the first corner at `startDeg` (screen angles, 0 = right, 90 = down). */
function polygon(cx: number, cy: number, r: number, k: number, startDeg: number): string {
  const corner = (i: number): string => {
    const a = ((startDeg + (360 / k) * i) * Math.PI) / 180;
    return `${num(cx + r * Math.cos(a))} ${num(cy + r * Math.sin(a))}`;
  };
  return `M${Array.from({ length: k }, (_, i) => corner(i)).join("L")}Z`;
}
const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => [cx + r * Math.cos((deg * Math.PI) / 180), cy + r * Math.sin((deg * Math.PI) / 180)];
const at = (p: readonly [number, number]): string => `${num(p[0])} ${num(p[1])}`;

/** A curved slot: centre line radius `rm`, half width `hw`, from angle `a1` to `a2` (screen degrees, increasing = clockwise, -90 = up). */
function arcSlot(cx: number, cy: number, rm: number, hw: number, a1: number, a2: number): string {
  const ro = rm + hw;
  const ri = rm - hw;
  const big = a2 - a1 > 180 ? 1 : 0;
  return (
    `M${at(polar(cx, cy, ro, a1))}A${num(ro)} ${num(ro)} 0 ${big} 1 ${at(polar(cx, cy, ro, a2))}` +
    `A${num(hw)} ${num(hw)} 0 0 1 ${at(polar(cx, cy, ri, a2))}` +
    `A${num(ri)} ${num(ri)} 0 ${big} 0 ${at(polar(cx, cy, ri, a1))}` +
    `A${num(hw)} ${num(hw)} 0 0 1 ${at(polar(cx, cy, ro, a1))}Z`
  );
}

// ---- Rectangle from the centre: the dashed diagonals end at the inner corners of the rectangle stroke, not beyond ----
const RC = { x0: 4, x1: 20, y0: 6, y1: 18 };
const rcInset = SKETCH_STROKE.made / 2;
const rcLen = Math.hypot(RC.x1 - RC.x0 - 2 * rcInset, RC.y1 - RC.y0 - 2 * rcInset);
/** Five dashes with butt caps: both ends and the middle carry a dash, the middle one lies under the centre point, so the two diagonals look the same around it. */
const RC_DASH = dashFit(rcLen, 2.2, 5);
const rcDiagonals = (): string => {
  const [a, b, c, d] = [RC.x0 + rcInset, RC.x1 - rcInset, RC.y0 + rcInset, RC.y1 - rcInset];
  return `M${num(a)} ${num(c)}L${num(b)} ${num(d)}M${num(a)} ${num(d)}L${num(b)} ${num(c)}`;
};

// ---- Circle at two tangent lines: the circle touches the vertical and the horizontal line from inside ----
const T2 = { left: 3.5, bottom: 20.5, r: 7.5 };
const t2cx = T2.left + T2.r + MADE_GIVEN;
const t2cy = T2.bottom - T2.r - MADE_GIVEN;

// ---- Circle at three tangent lines: the inscribed circle of the triangle (its centre lines), shrunk by the strokes ----
const TRI: readonly [number, number][] = [
  [12, 2.5],
  [2.5, 20.5],
  [21.5, 20.5],
];
const triSide = (i: number): number => Math.hypot(TRI[(i + 1) % 3]![0] - TRI[i]![0], TRI[(i + 1) % 3]![1] - TRI[i]![1]);
const triPerimeter = triSide(0) + triSide(1) + triSide(2);
const triArea = Math.abs((TRI[1]![0] - TRI[0]![0]) * (TRI[2]![1] - TRI[0]![1]) - (TRI[2]![0] - TRI[0]![0]) * (TRI[1]![1] - TRI[0]![1])) / 2;
const triInRadius = (2 * triArea) / triPerimeter;
/** Incentre: the corners weighted by the length of the opposite side. */
const triIncentre: [number, number] = [
  (triSide(1) * TRI[0]![0] + triSide(2) * TRI[1]![0] + triSide(0) * TRI[2]![0]) / triPerimeter,
  (triSide(1) * TRI[0]![1] + triSide(2) * TRI[1]![1] + triSide(0) * TRI[2]![1]) / triPerimeter,
];

// ---- Polygons: hexagon, corner radius HEX, side distance HEX_SIDE ----
const HEX = 9.2;
const HEX_SIDE = HEX * Math.sin(Math.PI / 3);
/** The circle of the outer polygon lies inside the hexagon and touches the middle of every side: its stroke edge meets the inner edge of the side. */
const HEX_CIRCLE = HEX_SIDE - touching("made", "help");
const hexBottomLeft = polar(12, 12, HEX, 120);
const hexBottomRight = polar(12, 12, HEX, 60);

// A square of 6 pixels at the toolbar size (6.55 units) with its upper left corner at (x, y).
const SQUARE = pc(9) - pc(3);
const square = (x: number, y: number): string => `M${x} ${y}h${SQUARE}v${SQUARE}h${-SQUARE}Z`;

// ---- Slots ----
const SLOT = "M8 7H16A5 5 0 0 1 16 17H8A5 5 0 0 1 8 7Z";
// Curved slot: pivot (12, 20.2), centre line radius 9.5, half width 2.5, plus and minus 50 degrees around the top.
const AS = { cx: 12, cy: 20.2, rm: 9.5, hw: 2.5, a1: -140, a2: -40 };
const asE1 = polar(AS.cx, AS.cy, AS.rm, AS.a1);
const asE2 = polar(AS.cx, AS.cy, AS.rm, AS.a2);
const asTop = polar(AS.cx, AS.cy, AS.rm, -90);
const asShape = arcSlot(AS.cx, AS.cy, AS.rm, AS.hw, AS.a1, AS.a2);

// ---- Constraint symbols ----
const TAN_LINE_X = pc(5);
const TAN_R = 5.2;
/**
 * Collinear: two lines on one straight line; the gap between them is the accent, one dash with a gap on each side, so no accent stroke touches
 * a neutral one. The end gaps are longer by the round cap of the neutral line, so all gaps look equal.
 */
const COL_GAP = Math.hypot(15 - 9, 9 - 15);
const COL_VISIBLE_GAP = 1.4;
const COL_END = COL_VISIBLE_GAP + SKETCH_STROKE.given / 2;
const COL_PATTERN = [0, COL_END, COL_GAP - 2 * COL_END, COL_END].map(num).join(" ");

const sketchCreate = {
  // Lines: the centre line is drawn like a line, the dots at both ends mark it; the line from the middle starts at the centre.
  toolCenterline: [made("M5 19L19 5"), dot(5, 19), dot(19, 5)],
  toolLineMidpoint: [made("M5 19L19 5"), dot(12, 12), dot(19, 5)],

  // Rectangles: a straight rectangle without points (it may lie tilted when drawn); the centre with the dashed diagonals.
  toolRect3P: [made("M4 7H20V17H4Z")],
  // (Shifted by 0.15 units as a whole: the sides then fall on pixel rows at 125 % display scaling as well; nothing to see.)
  toolRectCenter: nudge(
    [
      help(rcDiagonals(), RC_DASH, { strokeLinecap: "butt" }),
      made(`M${RC.x0} ${RC.y0}H${RC.x1}V${RC.y1}H${RC.x0}Z`),
      dot(12, 12),
    ],
    -0.15,
    0,
  ),

  // Circles: two points across, three points on it, and tangent to two or to three lines (the circle touches each line from inside).
  toolCircle2P: [ring("made", 12, 12, 8), dot(4, 12), dot(20, 12)],
  toolCircle3P: [ring("made", 12, 12, 8), dot(12, 4), dot(5.07, 16), dot(18.93, 16)],
  toolCircle2T: [given(`M${T2.left} 3V${T2.bottom}H21`), ring("made", t2cx, t2cy, T2.r)],
  toolCircle3T: [
    given(`M${at(TRI[0]!)}L${at(TRI[1]!)}L${at(TRI[2]!)}Z`),
    ring("made", triIncentre[0], triIncentre[1], triInRadius - MADE_GIVEN),
  ],

  // Arcs: three points, the centre with its two radii, and the arc that continues a line without a kink.
  toolArc3P: [made("M3 17A9.06 9.06 0 0 1 21 17"), dot(3, 17), dot(21, 17), dot(12, 9)],
  toolArcCenter: [made("M3.34 12A10 10 0 0 1 20.66 12"), help("M12 17L3.34 12M12 17L20.66 12"), dot(12, 17)],
  toolArcTangent: [given("M3 17H9"), made("M9 17A11 11 0 0 0 20 6"), dot(9, 17), dot(20, 6)],

  // Polygons: the circle of the size (touching the middle of every side, or through the corners) with the centre.
  toolPolygonOuter: [made(polygon(12, 12, HEX, 6, 0)), ring("help", 12, 12, HEX_CIRCLE), dot(12, 12)],
  toolPolygonInner: [made(polygon(12, 12, HEX, 6, 0)), ring("help", 12, 12, HEX), dot(12, 12)],
  toolPolygonEdge: [made(polygon(12, 12, HEX, 6, 0)), dot(hexBottomRight[0], hexBottomRight[1]), dot(hexBottomLeft[0], hexBottomLeft[1])],

  // Slots: the two centres, the two ends, the middle with one end (the clicks of the tool: middle, then an outer end), and the two curved ones.
  toolSlotCenters: [made(SLOT), dot(8, 12), dot(16, 12)],
  toolSlotOverall: [made(SLOT), dot(3, 12), dot(21, 12)],
  toolSlotCenterPoint: [made(SLOT), dot(12, 12), dot(21, 12)],
  // Curved slot by three points: the centres of both ends and a point on the arc between them, on the dashed centre line.
  toolSlotArc3P: [
    made(asShape),
    help(`M${at(asE1)}A${AS.rm} ${AS.rm} 0 0 1 ${at(asE2)}`, DASH),
    dot(asE1[0], asE1[1]),
    dot(asE2[0], asE2[1]),
    dot(asTop[0], asTop[1]),
  ],
  // Curved slot by its centre: the pivot with a thin radius to the centre of each end.
  toolSlotArcCenter: [
    made(asShape),
    help(`M${at([AS.cx, AS.cy])}L${at(asE1)}M${at([AS.cx, AS.cy])}L${at(asE2)}`),
    dot(AS.cx, AS.cy),
    dot(asE1[0], asE1[1]),
    dot(asE2[0], asE2[1]),
  ],

  // Curves: ellipse with its centre, the spline through its points, the spline pulled by its control points, the conic with start, end and apex.
  toolEllipse: [made("M3 12A9 5.5 0 1 0 21 12A9 5.5 0 1 0 3 12Z"), dot(12, 12)],
  toolSplineFit: [made("M3.5 16C6 5 10 5 12 12S18 19 20.5 8"), dot(3.5, 16), dot(12, 12), dot(20.5, 8)],
  toolSplineCtrl: [made("M3.5 17C8 5 16 19 20.5 7"), help("M3.5 17L8 5L16 19L20.5 7", DASH), dot(3.5, 17), dot(8, 5), dot(16, 19), dot(20.5, 7)],
  toolConic: [made("M3.5 19Q3.5 6 20.5 6"), help("M3.5 19V6H20.5", DASH), dot(3.5, 19), dot(20.5, 6), dot(3.5, 6)],

  // Point (the point itself is the result, the cross is only its place), text (a capital T with a foot stroke).
  toolPoint: nudge([help("M12 3V21M3 12H21"), fdot(12, 12)], -HALF_PX, -HALF_PX),
  toolText: [made(`M${pc(5)} ${pc(7)}V${pc(5)}H${pc(15)}V${pc(7)}M${pc(10)} ${pc(5)}V${pc(16)}M${pc(8)} ${pc(16)}H${pc(12)}`)],

  // Relations: the copy is what the function adds (accent), the original and the helper axis stay neutral.
  toolSketchMirror: [help("M12 3V21", DASH), given("M9.5 6V18H4Z"), made("M14.5 6V18H20Z")],
  toolSketchPatternRect: [
    given(square(pc(3), pc(3))),
    made(square(pc(12), pc(3))),
    made(square(pc(3), pc(12))),
    made(square(pc(12), pc(12))),
    help(`M${pc(9)} ${pc(6)}H${pc(12)}M${pc(9)} ${pc(15)}H${pc(12)}M${pc(6)} ${pc(9)}V${pc(12)}M${pc(15)} ${pc(9)}V${pc(12)}`),
  ],
  toolSketchPatternCirc: [
    ring("help", 12, 12, 7.5, dashRing(7.5, 2, 12)),
    ring("given", 12, 4.5, 2.3),
    ring("made", 19.5, 12, 2.3),
    ring("made", 12, 19.5, 2.3),
    ring("made", 4.5, 12, 2.3),
    dot(12, 12),
  ],

  // Constraint symbols (the identifying part in the constraint accent --c-constraint-accent, the rest neutral; shapes of the constraint mockup round 2, E116).
  // Tangent: a line and a circle beside it that touches it.
  conTangent: [given(`M${TAN_LINE_X} 3.5V20.5`), accRing(TAN_LINE_X + TAN_R + MADE_GIVEN, 12, TAN_R)],
  // Midpoint: the line is entirely neutral, only the point in its middle is accent.
  conMidpoint: nudge([given("M3 12H21"), accDot(12, 12)], 0, -HALF_PX),
  // Concentric: two circles with one centre; the inner one is the accent.
  conConcentric: [ring("given", 12, 12, 9), accRing(12, 12, 5)],
  // Collinear: the two lines are neutral, the gap between them on the same straight line is the accent (two dashes, never touching a line).
  conCollinear: [given("M3.5 20.5L9 15M15 9L20.5 3.5"), acc("M9 15L15 9", { strokeLinecap: "butt", strokeDasharray: COL_PATTERN })],
  // Symmetric: the axis is the accent, two arrows point outward.
  conSymmetric: nudge([acc("M12 3.5V20.5"), given("M9.2 12H3.5M6.5 9L3.5 12L6.5 15M14.8 12H20.5M17.5 9L20.5 12L17.5 15")], -HALF_PX, -HALF_PX),
} as const satisfies GlyphSet;

export default sketchCreate;
