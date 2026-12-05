// The conic curve tool: four clicks. The start and the end of the curve, then the apex where the tangents of both ends meet, then a point
// the curve passes through, which sets rho (how full the curve is). The point is taken on the line from the middle of the chord to the
// apex: halfway is a parabola, nearer the chord a piece of an ellipse, nearer the apex a piece of a hyperbola. rho is rounded to three
// decimals and kept between 0.01 and 0.99.
import type { Scalar } from "../../../document/types.ts";
import { conicRho, DEFAULT_RHO, degenerateConic, type ConicShapeInput } from "../../../model/sketch-shapes/conic.ts";
import { evaluateSpline } from "../../../model/spline-math.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import type { P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { DrawToolModule, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    conic: true;
  }
  interface DrawPromptIds {
    conicStart: true;
    conicEnd: true;
    conicApex: true;
    conicThrough: true;
  }
}

/** How many segments the rubber band of the curve is drawn with. */
const SAMPLES = 48;

const xy = (p: P): { x: number; y: number } => ({ x: p[0], y: p[1] });

/** The points of the conic start - apex - end with the fullness rho, from the start to the end. */
export function conicPolyline(start: P, apex: P, end: P, rho: number): [number, number][] {
  const w = rho / (1 - rho);
  const data = { degree: 2, poles: [xy(start), xy(apex), xy(end)], knots: [0, 1], mults: [3, 3], weights: [1, w, 1] };
  return Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const at = evaluateSpline(data, i / SAMPLES, 0)[0]!;
    return [at.x, at.y];
  });
}

/** The rho for a point the curve is to pass through (rounded to three decimals), or the default while there is no usable point. */
export function rhoThrough(start: P, apex: P, end: P, through: P | null): number {
  const rho = through ? conicRho(xy(start), xy(apex), xy(end), xy(through)) : null;
  return rho === null ? DEFAULT_RHO : Math.round(rho * 1000) / 1000;
}

export class ConicTool extends MultiPointTool {
  readonly id = "conic" as const;
  protected readonly clicks = 4;

  prompt(): PromptId {
    return (["conicStart", "conicEnd", "conicApex", "conicThrough"] as const)[Math.min(this.anchors.length, 3)]!;
  }

  override preview(): SketchPreview | null {
    const points = this.rubberPoints();
    if (points.length === 0) return null;
    const hints = this.anchorHints();
    const marks = this.anchors.map((a): [number, number] => [a.at[0], a.at[1]]);
    const [start, end, apex, through] = points;
    if (!end || !(Math.hypot(end[0] - start![0], end[1] - start![1]) > 1e-6)) return { points: marks, hints };
    if (!apex) return { lines: [{ a: [start![0], start![1]], b: [end[0], end[1]], construction: true }], points: marks, hints };
    const guide = (a: P, b: P) => ({ a: [a[0], a[1]] as [number, number], b: [b[0], b[1]] as [number, number], construction: true });
    const lines = [guide(start!, apex), guide(apex, end)];
    if (degenerateConic(xy(start!), xy(apex), xy(end))) return { lines, points: marks, hints };
    // The curve follows the pointer as the point it passes through only once the apex is set; until then it is the parabola.
    const rho = this.anchors.length >= 3 ? rhoThrough(start!, apex, end, through ?? null) : DEFAULT_RHO;
    return { lines, polylines: [{ points: conicPolyline(start!, apex, end, rho) }], points: marks, hints };
  }

  protected async commit(): Promise<void> {
    const [start, end, apex] = [this.anchors[0], this.anchors[1], this.anchors[2]];
    const through = this.pointerAt();
    if (!start || !end || !apex) return;
    if (degenerateConic(xy(start.at), xy(apex.at), xy(end.at))) {
      // The apex lies on the line from start to end: not a curve. The click that completed the shape is not kept.
      this.anchors = this.anchors.slice(0, this.clicks - 1);
      return;
    }
    const rho: Scalar = { value: rhoThrough(start.at, apex.at, end.at, through) };
    const input: ConicShapeInput = { start: start.input, apex: apex.input, end: end.input, rho };
    const outcome = await this.ctx.run({ kind: "conic" }, () => this.ctx.editor.addShape("conic", input));
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const conic: DrawToolModule<"conic"> = {
  id: "conic",
  glyph: "toolConic",
  draws: true,
  order: 75,
  repeatable: true,
  toolbar: { group: "create", family: "curve" },
  create: (ctx) => new ConicTool(ctx),
};

export default conic;
