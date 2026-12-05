// The tangent arc: it starts at the end point of a line or arc and leaves it in the same direction; the second click sets where it ends.
// The shape ties the two with a tangent constraint. The radius can be typed (the arc then ends on its circle in the direction of the
// pointer) and becomes a driving radius dimension. The first click only counts on the end point of a line or an arc; the prompt says so.
import { angleAt, around, tangentArc, tangentArcShape, type Pt } from "../../../model/arc-math.ts";
import type { Quantity } from "../../../document/types.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { arcPreview, curveEndingAt, lengthAlong, ToolFields, tup, type TangentSource } from "../arc-tool-parts.ts";
import { distance, type P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import { anchorOf, type Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, Pointer, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    arcTangent: true;
  }
  interface DrawPromptIds {
    arcTangentStart: true;
    arcTangentEnd: true;
  }
}

/** What the tool makes of the pointer: the arc, where it ends and what it is the radius of. */
export interface TangentPlan {
  center: Pt;
  radius: number;
  counterClockwise: boolean;
  /** The free end point, or the anchor under the pointer when it is an existing place. */
  end: Pt;
}

export class ArcTangentTool extends MultiPointTool {
  readonly id = "arcTangent" as const;
  protected readonly clicks = 2;
  override readonly typed = new ToolFields<"arcRadius">([{ id: "arcRadius", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());
  /** The curve the arc continues, found when the start was clicked. */
  private source: TangentSource | null = null;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "arcTangentStart" : "arcTangentEnd";
  }

  override reset(): void {
    super.reset();
    this.source = null;
  }

  /** The curve that ends at the anchor, when the anchor is an existing point. */
  private sourceAt(anchor: Anchor): TangentSource | null {
    return anchor.kind === "point" && anchor.ref !== undefined ? curveEndingAt(this.ctx.view(), anchor.ref) : null;
  }

  /** Only the end point of a line or an arc starts the tool; any other click is ignored (the prompt tells where to click). */
  override async down(pointer: Pointer): Promise<void> {
    if (this.anchors.length === 0) {
      const source = this.sourceAt(anchorOf(pointer, this.ctx.view()));
      if (!source) {
        this.cursor = pointer;
        return;
      }
      this.source = source;
    }
    await super.down(pointer);
  }

  /** The arc from the start to the pointer (or to the typed radius's circle): null while there is none. */
  private plan(): TangentPlan | null {
    const start = this.anchors[0];
    const source = this.source;
    const p = this.anchorAt(1);
    if (!start || !source || !p) return null;
    const radius = this.typed.value("arcRadius");
    if (radius) {
      // The centre is on the normal of the tangent, on the side of the pointer; the arc ends on the circle in the pointer's direction.
      const n: P = [-source.direction[1], source.direction[0]];
      const side = (p.at[0] - start.at[0]) * n[0] + (p.at[1] - start.at[1]) * n[1] < 0 ? -1 : 1;
      const center: Pt = [start.at[0] + n[0] * radius.value * side, start.at[1] + n[1] * radius.value * side];
      if (distance(center, p.at) < EPSILON_MM) return null;
      const end = around(center, angleAt(center, p.at), radius.value);
      return { center, radius: radius.value, counterClockwise: side > 0, end };
    }
    const arc = tangentArc(start.at, source.direction, p.at);
    return arc ? { center: arc.center, radius: arc.radius, counterClockwise: arc.counterClockwise, end: p.at } : null;
  }

  override preview(): SketchPreview | null {
    const start = this.anchors[0];
    if (!start) return null;
    const hints = this.anchorHints();
    const points = [tup(start.at)];
    const plan = this.plan();
    if (!plan) return { points, hints };
    const [from, to] = plan.counterClockwise ? [start.at, plan.end] : [plan.end, start.at];
    return { arcs: [arcPreview(plan.center, from, to)], points, hints: [...hints, { kind: "tangent", at: tup(start.at) }] };
  }

  override liveFields(): LiveField[] {
    const start = this.anchors[0];
    const plan = this.plan();
    if (!start) return [];
    const centre = plan?.center ?? start.at;
    const towards = plan?.end ?? start.at;
    const dir: P = distance(centre, towards) > EPSILON_MM ? [(towards[0] - centre[0]) / distance(centre, towards), (towards[1] - centre[1]) / distance(centre, towards)] : [1, 0];
    return [{ id: "arcRadius", value: plan?.radius ?? 0, dim: lengthAlong(centre, towards), at: [(centre[0] + towards[0]) / 2, (centre[1] + towards[1]) / 2], away: [-dir[1], dir[0]], either: true }];
  }

  protected async commit(): Promise<void> {
    const start = this.anchors[0];
    const source = this.source;
    const end = this.anchorAt(1);
    const plan = this.plan();
    if (!start || !source || !end || !plan) {
      // No arc (the end is on the tangent line, or the radius would be too large): the last click is taken back.
      this.anchors = this.anchors.slice(0, 1);
      return;
    }
    const shape = tangentArcShape(start.at, plan.end, { center: plan.center, radius: plan.radius, counterClockwise: plan.counterClockwise });
    const typedRadius: Quantity | undefined = this.typed.value("arcRadius");
    // With a typed radius the end is a new point on the circle; otherwise it is where the user clicked, existing points included.
    const endInput = typedRadius ? { x: plan.end[0], y: plan.end[1] } : end.input;
    const [first, second] = shape.startsAt === "first" ? [start.input, endInput] : [endInput, start.input];
    const outcome = await this.ctx.run({ kind: "arcTangent" }, () =>
      this.ctx.editor.addShape("arc", {
        center: { x: plan.center[0], y: plan.center[1] },
        start: first,
        end: second,
        tangentTo: source.id,
        ...(typedRadius ? { radius: typedRadius } : {}),
      }),
    );
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const arcTangent: DrawToolModule<"arcTangent"> = {
  id: "arcTangent",
  glyph: "toolArcTangent",
  draws: true,
  order: 42,
  repeatable: true,
  toolbar: { group: "create", family: "arc" },
  create: (ctx) => new ArcTangentTool(ctx),
};

export default arcTangent;
