// The three polygon tools. Inner and outer polygons are drawn from the centre: the pointer sets the size of the helper circle and where the
// polygon is turned to (inner: the first corner lies in the direction of the pointer, the radius line runs to a corner; outer: the middle of a
// side does, the radius line runs to the side's middle and the circle touches the sides). The edge polygon is drawn from one side. The number of
// sides is typed at the shape (3 to 100, default 6); the size can be typed too and only a typed size becomes the shape's dimension: the
// diameter of the helper circle, or the length of the edge (a size taken from the pointer sets no dimension). The shape that is made is
// sketch-shapes/polygon.ts.
import { mm } from "../../document/index.ts";
import type { Quantity } from "../../document/types.ts";
import { angleAt, around, DEFAULT_POLYGON_SIDES, polygonAroundCircle, polygonInCircle, polygonOnEdge, type Pt, type RegularPolygon } from "../../model/arc-math.ts";
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { labelOnly, outlineLines, SIDES_RULE, ToolFields, tup } from "./arc-tool-parts.ts";
import { liveCircle, liveLine } from "./field-layout.ts";
import { distance, mid, type P } from "./geometry.ts";
import { MultiPointTool } from "./multi-point-tool.ts";
import type { LiveField, PromptId } from "./tool.ts";
import { EPSILON_MM } from "./two-point-tool.ts";

type FieldId = "sides" | "diameter" | "length";

const unitTowards = (from: P, to: P): P => {
  const l = distance(from, to);
  return l > EPSILON_MM ? [(to[0] - from[0]) / l, (to[1] - from[1]) / l] : [1, 0];
};

// ------------------------------------------------------------------------------------------------ inner and outer

/** The polygon of the pointer: the shape's input values and what the rubber band shows. */
interface CirclePlan {
  poly: RegularPolygon;
  /** The radius of the helper circle that carries the size: the circumcircle (inner) or the incircle (outer). */
  size: number;
  /** Degrees counter-clockwise from +u. */
  angleDeg: number;
  diameter: Quantity | undefined;
}

export abstract class PolygonCircleTool extends MultiPointTool {
  abstract override readonly id: "polygonInner" | "polygonOuter";
  protected readonly clicks = 2;
  override readonly typed = new ToolFields<FieldId>(
    [
      { id: "sides", kind: "count", rule: SIDES_RULE },
      { id: "diameter", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );
  protected abstract readonly inner: boolean;
  protected abstract readonly prompts: readonly [PromptId, PromptId];

  prompt(): PromptId {
    return this.prompts[this.anchors.length === 0 ? 0 : 1];
  }

  protected sides(): number {
    return this.typed.count("sides") ?? DEFAULT_POLYGON_SIDES;
  }

  private plan(): CirclePlan | null {
    const c = this.anchors[0];
    const p = this.anchorAt(1);
    if (!c || !p) return null;
    const diameter = this.typed.value("diameter");
    const reach = distance(c.at, p.at);
    const size = diameter ? diameter.value / 2 : reach;
    if (!(size > EPSILON_MM)) return null;
    const angle = reach > EPSILON_MM ? angleAt(c.at, p.at) : 0;
    const poly = this.inner ? polygonInCircle(c.at, size, angle, this.sides()) : polygonAroundCircle(c.at, size, angle, this.sides());
    return { poly, size, angleDeg: (angle * 180) / Math.PI, diameter };
  }

  override preview(): SketchPreview | null {
    const c = this.anchors[0];
    if (!c) return null;
    const hints = this.anchorHints();
    const plan = this.plan();
    const points = [tup(c.at)];
    if (!plan) return { points, hints };
    const circles = [{ c: tup(c.at), r: plan.poly.circumRadius, construction: true }];
    if (!this.inner) circles.push({ c: tup(c.at), r: plan.poly.apothem, construction: true });
    // The radius line the symbol shows: to a corner (inner) or to the middle of a side (outer).
    const tip: Pt = this.inner ? plan.poly.vertices[0]! : around(c.at, (plan.angleDeg * Math.PI) / 180, plan.poly.apothem);
    return { lines: [...outlineLines(plan.poly.vertices), { a: tup(c.at), b: tup(tip), construction: true }], circles, points, hints };
  }

  override liveFields(): LiveField[] {
    const c = this.anchors[0];
    if (!c) return [];
    const plan = this.plan();
    const p = this.pointerAt() ?? c.at;
    const towards = unitTowards(c.at, p);
    const d = plan ? 2 * plan.size : 0;
    return [
      { id: "sides", value: this.sides(), dim: labelOnly(c.at, [0, -1], 30), at: c.at, away: [0, -1] },
      { id: "diameter", value: d, dim: liveCircle(c.at, d, towards), at: [c.at[0] + (towards[0] * d) / 2, c.at[1] + (towards[1] * d) / 2], away: towards },
    ];
  }

  protected async commit(): Promise<void> {
    const c = this.anchors[0];
    const p = this.anchorAt(1);
    const plan = this.plan();
    if (!c || !p || !plan) {
      this.anchors = this.anchors.slice(0, 1);
      return;
    }
    // An inner polygon's first corner is the point under the pointer: an existing point or curve there holds the corner, as a click would.
    const hold = this.inner && !plan.diameter && (p.kind === "point" || p.kind === "origin" || p.kind === "curve");
    const outcome = await this.ctx.run({ kind: this.id }, () =>
      this.ctx.editor.addShape("polygon", {
        mode: this.inner ? "inner" : "outer",
        sides: this.typed.countInput("sides") ?? DEFAULT_POLYGON_SIDES,
        center: c.input,
        diameter: plan.diameter ?? mm(2 * plan.size),
        // Only a typed diameter is a dimension; one that comes from the pointer sizes the polygon and nothing more.
        dimension: plan.diameter !== undefined,
        angle: plan.angleDeg,
        ...(hold ? { firstCorner: p.input } : {}),
      }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

// ------------------------------------------------------------------------------------------------ edge

export class PolygonEdgeTool extends MultiPointTool {
  readonly id = "polygonEdge" as const;
  protected readonly clicks = 2;
  override readonly typed = new ToolFields<FieldId>(
    [
      { id: "sides", kind: "count", rule: SIDES_RULE },
      { id: "length", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  prompt(): PromptId {
    return this.anchors.length === 0 ? "polygonEdgeStart" : "polygonEdgeEnd";
  }

  private sides(): number {
    return this.typed.count("sides") ?? DEFAULT_POLYGON_SIDES;
  }

  /** The second corner: the typed length along the pointer's direction, or where the pointer is. */
  private edge(): { end: Pt; length: Quantity | undefined } | null {
    const s = this.anchors[0];
    const p = this.anchorAt(1);
    if (!s || !p) return null;
    const length = this.typed.value("length");
    if (length) return { end: around(s.at, distance(s.at, p.at) > EPSILON_MM ? angleAt(s.at, p.at) : 0, length.value), length };
    return distance(s.at, p.at) > EPSILON_MM ? { end: p.at, length: undefined } : null;
  }

  private poly(): RegularPolygon | null {
    const s = this.anchors[0];
    const edge = this.edge();
    return s && edge ? polygonOnEdge(s.at, edge.end, this.sides()) : null;
  }

  override preview(): SketchPreview | null {
    const s = this.anchors[0];
    if (!s) return null;
    const hints = this.anchorHints();
    const poly = this.poly();
    const points = [tup(s.at)];
    if (!poly) return { points, hints };
    return { lines: outlineLines(poly.vertices), circles: [{ c: tup(poly.center), r: poly.circumRadius, construction: true }], points, hints };
  }

  override liveFields(): LiveField[] {
    const s = this.anchors[0];
    if (!s) return [];
    const poly = this.poly();
    const edge = this.edge();
    const out: LiveField[] = [{ id: "sides", value: this.sides(), dim: labelOnly(poly?.center ?? s.at, [0, -1], 30), at: poly?.center ?? s.at, away: [0, -1] }];
    const to = edge?.end ?? this.pointerAt() ?? s.at;
    const m = mid(s.at, to);
    const away: P = poly ? unitTowards(poly.center, m) : [0, -1];
    out.push({ id: "length", value: distance(s.at, to), dim: liveLine(s.at, to, this.ctx.pxPerMm()).length, at: m, away });
    return out;
  }

  protected async commit(): Promise<void> {
    const s = this.anchors[0];
    const p = this.anchorAt(1);
    const edge = this.edge();
    if (!s || !p || !edge || !this.poly()) {
      this.anchors = this.anchors.slice(0, 1);
      return;
    }
    // A typed length puts the second corner on a new point; otherwise it is the clicked place, an existing point included.
    const to = edge.length ? { x: edge.end[0], y: edge.end[1] } : p.input;
    const outcome = await this.ctx.run({ kind: "polygonEdge" }, () =>
      this.ctx.editor.addShape("polygon", { mode: "edge", sides: this.typed.countInput("sides") ?? DEFAULT_POLYGON_SIDES, from: s.input, to, length: edge.length ?? mm(distance(s.at, edge.end)), dimension: edge.length !== undefined }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}
