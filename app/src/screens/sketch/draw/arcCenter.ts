// The centre point arc: the centre, the start (which sets the radius) and the end, which sets how far the arc runs. The pointer is followed
// round the centre (SweepTracker), so the arc can run either way and past half a turn; the sketch stores arcs counter-clockwise, so one
// drawn clockwise is stored from the end to the start. The radius can be typed after the centre (Enter sets the start at that distance in the
// direction of the pointer and becomes a driving radius dimension), the angle of the arc after the start.
import type { Quantity } from "../../../document/types.ts";
import { angleAt, around, sweptArc, SweepTracker, TAU, type ArcShape, type Pt } from "../../../model/arc-math.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { arcPreview, lengthAlong, ToolFields, tup, labelOnly } from "../arc-tool-parts.ts";
import { distance, type P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, Pointer, PromptId, ToolContext } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    arcCenter: true;
  }
  interface DrawPromptIds {
    arcCenterCentre: true;
    arcCenterStart: true;
    arcCenterEnd: true;
  }
}

type FieldId = "arcRadius" | "angle";

export class ArcCenterTool extends MultiPointTool {
  readonly id = "arcCenter" as const;
  protected readonly clicks = 3;
  override readonly typed = new ToolFields<FieldId>(
    [
      { id: "arcRadius", kind: "length", sign: "positive" },
      { id: "angle", kind: "angle", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );
  private readonly tracker = new SweepTracker();
  private sweeping = false;
  /** The radius typed before the start was set: it becomes the arc's radius dimension. */
  private typedRadius: Quantity | undefined;

  constructor(ctx: ToolContext) {
    super(ctx);
    this.typed.setStage(["arcRadius"]);
  }

  prompt(): PromptId {
    return this.anchors.length === 0 ? "arcCenterCentre" : this.anchors.length === 1 ? "arcCenterStart" : "arcCenterEnd";
  }

  override reset(): void {
    super.reset();
    this.sweeping = false;
    this.typedRadius = undefined;
    this.typed.setStage(["arcRadius"]);
  }

  /** Fields of the stage: the radius while the start is open, the angle while the end is. */
  private stage(): void {
    this.typed.setStage(this.anchors.length >= 2 ? ["angle"] : ["arcRadius"]);
  }

  // ------------------------------------------------------------------------------------------------ the sweep

  private beginSweep(): void {
    this.stage();
    if (this.sweeping || this.anchors.length !== 2) return;
    this.sweeping = true;
    this.tracker.start(angleAt(this.anchors[0]!.at, this.anchors[1]!.at));
  }

  private follow(): void {
    const c = this.anchors[0];
    const p = this.pointerAt();
    if (this.sweeping && this.anchors.length === 2 && c && p && distance(c.at, p) > EPSILON_MM) this.tracker.follow(angleAt(c.at, p));
  }

  override hover(pointer: Pointer): void {
    super.hover(pointer);
    this.follow();
  }

  override async down(pointer: Pointer): Promise<void> {
    this.cursor = pointer;
    this.follow();
    await super.down(pointer);
    this.beginSweep();
  }

  override async up(pointer: Pointer): Promise<void> {
    await super.up(pointer);
    this.beginSweep();
  }

  /** Enter: with the start still open a typed radius sets the start; otherwise the arc is finished (typed angle). */
  override async commitTyped(): Promise<void> {
    if (this.anchors.length === 1) {
      const radius = this.typed.value("arcRadius");
      const c = this.anchors[0]!;
      const p = this.pointerAt();
      if (!radius || !p || distance(c.at, p) < EPSILON_MM) return;
      const at = around(c.at, angleAt(c.at, p), radius.value);
      const start: Anchor = { kind: "free", input: { x: at[0], y: at[1] }, at };
      this.anchors = [...this.anchors, start];
      this.typedRadius = radius;
      this.typed.close();
      this.beginSweep();
      return;
    }
    await super.commitTyped();
  }

  // ------------------------------------------------------------------------------------------------ geometry

  /** The arc now: the centre, the start, and the sweep from the pointer or the typed angle. Null while there is none to show. */
  private arc(): (ArcShape & { startsAt: "first" | "second"; end: Pt; start: Pt }) | null {
    const c = this.anchors[0];
    const s = this.anchors[1];
    if (!c || !s) return null;
    const radius = distance(c.at, s.at);
    if (!(radius > EPSILON_MM)) return null;
    const startAngle = angleAt(c.at, s.at);
    const typed = this.typed.value("angle");
    const direction = this.tracker.sweep < 0 ? -1 : 1;
    // A typed angle takes the direction the pointer went; a full turn or more is no arc.
    const signed = typed ? direction * Math.min((typed.value * Math.PI) / 180, TAU - 1e-6) : this.tracker.sweep;
    if (Math.abs(signed) < 1e-6) return null;
    const shape = sweptArc(c.at, radius, startAngle, signed);
    return { ...shape, start: s.at, end: around(c.at, startAngle + signed, radius) };
  }

  override preview(): SketchPreview | null {
    const c = this.anchors[0];
    if (!c) return null;
    const hints = this.anchorHints();
    const points = this.anchors.map((a) => tup(a.at));
    const tail = this.pointerAt();
    const s = this.anchors[1];
    if (!s) return tail ? { lines: [{ a: tup(c.at), b: tup(tail), construction: true }], points, hints } : { points, hints };
    const arc = this.arc();
    if (!arc) return { lines: [{ a: tup(c.at), b: tup(s.at), construction: true }], points, hints };
    const from = arc.startsAt === "first" ? arc.start : arc.end;
    const to = arc.startsAt === "first" ? arc.end : arc.start;
    return { arcs: [arcPreview(c.at, from, to)], lines: [{ a: tup(c.at), b: tup(s.at), construction: true }], points, hints };
  }

  override liveFields(): LiveField[] {
    const c = this.anchors[0];
    if (!c) return [];
    const s = this.anchors[1];
    if (!s) {
      const p = this.pointerAt() ?? c.at;
      const dir: P = distance(c.at, p) > EPSILON_MM ? [(p[0] - c.at[0]) / distance(c.at, p), (p[1] - c.at[1]) / distance(c.at, p)] : [1, 0];
      return [{ id: "arcRadius", value: distance(c.at, p), dim: lengthAlong(c.at, p), at: [(c.at[0] + p[0]) / 2, (c.at[1] + p[1]) / 2], away: [-dir[1], dir[0]], either: true }];
    }
    const arc = this.arc();
    const degrees = arc ? (arc.sweep * 180) / Math.PI : 0;
    return [{ id: "angle", value: degrees, dim: labelOnly(c.at, [0, -1], 30), at: c.at, away: [0, -1] }];
  }

  protected async commit(): Promise<void> {
    const arc = this.arc();
    const c = this.anchors[0];
    const s = this.anchors[1];
    if (!arc || !c || !s) {
      this.anchors = this.anchors.slice(0, this.clicks - 1);
      return;
    }
    const free = (p: Pt) => ({ x: p[0], y: p[1] });
    // The end is a free point on the circle (an existing point under the pointer is not on it, unless it happens to be: no binding then).
    const [start, end] = arc.startsAt === "first" ? [s.input, free(arc.end)] : [free(arc.end), s.input];
    const radius = this.typedRadius;
    const outcome = await this.ctx.run({ kind: "arcCenter" }, () =>
      this.ctx.editor.addShape("arc", { center: c.input, start, end, ...(radius ? { radius } : {}) }),
    );
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const arcCenter: DrawToolModule<"arcCenter"> = {
  id: "arcCenter",
  glyph: "toolArcCenter",
  draws: true,
  order: 41,
  repeatable: true,
  toolbar: { group: "create", family: "arc" },
  create: (ctx) => new ArcCenterTool(ctx),
};

export default arcCenter;
