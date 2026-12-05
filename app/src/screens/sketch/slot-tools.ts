// The five slot tools. All of them end in the same two shapes (sketch-shapes/slot.ts): a straight slot between two cap centres, or an arc slot
// bent around a centre. They differ in the clicks that find the cap centres; the last click is always the width (the pointer is on the slot's
// edge, so the width is twice its distance from the axis, or from the centre arc), and the width can be typed. A typed width becomes the slot's
// dimension; a width taken from the pointer sizes the slot and sets none.
//   slotCenters      centre of the first end arc, centre of the second, width;
//   slotOverall      the two outermost points of the slot, width;
//   slotCenterPoint  the middle of the slot, one outermost point, width (an existing point there holds the slot's middle);
//   slotArc3p        cap centre, cap centre, a third point on the centre arc, width;
//   slotArcCenter    the centre the slot is bent around, the first cap centre, the second (swept round the centre), width.
import { mm } from "../../document/index.ts";
import type { Quantity } from "../../document/types.ts";
import {
  angleAt,
  arcThrough,
  around,
  distanceToLine,
  footOnLine,
  slotAroundArc,
  slotStraight,
  SweepTracker,
  sweptArc,
  type Pt,
} from "../../model/arc-math.ts";
import type { PointInput } from "../../model/index.ts";
import type { SlotShapeInput } from "../../model/sketch-shapes/slot.ts";
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { arcPreview, lengthAlong, sameSpot, ToolFields, tup } from "./arc-tool-parts.ts";
import { distance, type P } from "./geometry.ts";
import { MultiPointTool } from "./multi-point-tool.ts";
import type { Anchor } from "./snap.ts";
import type { LiveField, Pointer, PromptId } from "./tool.ts";
import { EPSILON_MM } from "./two-point-tool.ts";

type SlotId = "slotCenters" | "slotOverall" | "slotCenterPoint" | "slotArc3p" | "slotArcCenter";

const free = (p: Pt): PointInput => ({ x: p[0], y: p[1] });
const unit = (from: Pt, to: Pt): Pt => {
  const l = distance(from, to);
  return l > EPSILON_MM ? [(to[0] - from[0]) / l, (to[1] - from[1]) / l] : [1, 0];
};
const left = (d: Pt): Pt => [-d[1], d[0]];

/** What every slot tool has: one typed field (the width), the commit of a typed width at any stage, and taking back a click that makes no slot. */
abstract class SlotTool extends MultiPointTool {
  abstract override readonly id: SlotId;
  override readonly typed = new ToolFields<"width">([{ id: "width", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());

  /** The width the tool has now: the typed one, or the one the pointer gives (null: none yet). */
  protected widthOf(measured: number | null): { value: number; typed?: Quantity } | null {
    const typed = this.typed.value("width");
    if (typed) return { value: typed.value, typed };
    return measured !== null && measured > EPSILON_MM ? { value: measured } : null;
  }

  /** A click that sets a point equal to the one before it (the same place, the same existing point) is no point: it is dropped. */
  override async down(pointer: Pointer): Promise<void> {
    await super.down(pointer);
    const n = this.anchors.length;
    if (n >= 2 && n < this.clicks && sameSpot(this.anchors[n - 1]!, this.anchors[n - 2]!)) this.anchors = this.anchors.slice(0, n - 1);
  }

  /** Enter with a typed width: before the last click it places the next point where the pointer is (the width stays typed), at the last it commits. */
  override async commitTyped(): Promise<void> {
    if (!this.typed.hasValues) return;
    if (this.anchors.length < this.clicks - 1) {
      if (this.cursor) await this.down(this.cursor);
      return;
    }
    await super.commitTyped();
  }

  /** The shape's input, or null when the points make no slot. */
  protected abstract input(): SlotShapeInput | null;

  protected async commit(): Promise<void> {
    const made = this.input();
    if (!made) {
      // No slot (the width is too large for the arc, the ends too close): the last click is taken back.
      this.anchors = this.anchors.slice(0, this.clicks - 1);
      return;
    }
    const outcome = await this.ctx.run({ kind: this.id }, () => this.ctx.editor.addShape("slot", made));
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }

  override liveFields(): LiveField[] {
    return this.anchors.length >= 1 ? this.widthField() : [];
  }
  protected abstract widthField(): LiveField[];
}

// ------------------------------------------------------------------------------------------------ straight slots

interface StraightPlan {
  c1: Pt;
  c2: Pt;
  width: number;
  typed: Quantity | undefined;
}

/** The straight slots: two clicks give the axis (centres, outer ends, or middle and one end), the third gives the width. */
export abstract class StraightSlotTool extends SlotTool {
  protected readonly clicks = 3;
  protected abstract readonly prompts: readonly [PromptId, PromptId, PromptId];

  prompt(): PromptId {
    return this.prompts[Math.min(this.anchors.length, 2)]!;
  }

  /** The cap centres for the two clicks `a` and `b` and the half-width r; null when they do not make a slot. */
  protected abstract caps(a: Pt, b: Pt, r: number): [Pt, Pt] | null;
  /** The existing point the slot is centred on (centre point slots), as the shape's `middle`. */
  protected middle(): PointInput | undefined {
    return undefined;
  }
  /** The input points of the cap centres when the clicks are the cap centres themselves (an existing point there stays that point). */
  protected capInputs(_a: Anchor, _b: Anchor): [PointInput, PointInput] | null {
    return null;
  }

  protected plan(): StraightPlan | null {
    const a = this.anchors[0];
    const b = this.anchors[1];
    if (!a || !b) return null;
    const p = this.anchorAt(2);
    const width = this.widthOf(p ? 2 * distanceToLine(p.at, a.at, b.at) : null);
    if (!width) return null;
    const caps = this.caps(a.at, b.at, width.value / 2);
    return caps ? { c1: caps[0], c2: caps[1], width: width.value, typed: width.typed } : null;
  }

  override preview(): SketchPreview | null {
    const a = this.anchors[0];
    if (!a) return null;
    const hints = this.anchorHints();
    const points = this.anchors.map((x) => tup(x.at));
    const b = this.anchors[1];
    if (!b) {
      const tail = this.pointerAt();
      // The line between the cap centres is the centre line of the slot once it is made, so the rubber band draws it dash-dot (a centre line is
      // dash-dot, a construction line dashed).
      return tail ? { lines: [{ a: tup(a.at), b: tup(tail), construction: true, centerline: true }], points, hints } : { points, hints };
    }
    const plan = this.plan();
    const axis = { a: tup(a.at), b: tup(b.at), construction: true, centerline: true };
    if (!plan) return { lines: [axis], points, hints };
    const corners = slotStraight(plan.c1, plan.c2, plan.width / 2);
    if (!corners) return { lines: [axis], points, hints };
    return {
      lines: [
        { a: tup(corners.a), b: tup(corners.d) },
        { a: tup(corners.b), b: tup(corners.c) },
        { a: tup(plan.c1), b: tup(plan.c2), construction: true, centerline: true },
      ],
      arcs: [arcPreview(plan.c1, corners.a, corners.b), arcPreview(plan.c2, corners.c, corners.d)],
      points,
      hints,
    };
  }

  protected widthField(): LiveField[] {
    const a = this.anchors[0];
    const b = this.anchors[1];
    if (!a || !b) return [];
    const plan = this.plan();
    const p = this.pointerAt() ?? a.at;
    const d = unit(a.at, b.at);
    const foot = footOnLine(p, a.at, b.at);
    const side = (p[0] - foot[0]) * left(d)[0] + (p[1] - foot[1]) * left(d)[1] < 0 ? -1 : 1;
    const n: Pt = [left(d)[0] * side, left(d)[1] * side];
    const w = plan?.width ?? 0;
    const edge: P = [foot[0] + (n[0] * w) / 2, foot[1] + (n[1] * w) / 2];
    const other: P = [foot[0] - (n[0] * w) / 2, foot[1] - (n[1] * w) / 2];
    return [{ id: "width", value: w, dim: lengthAlong(other, edge), at: edge, away: n }];
  }

  protected input(): SlotShapeInput | null {
    const plan = this.plan();
    const a = this.anchors[0];
    const b = this.anchors[1];
    if (!plan || !a || !b) return null;
    const inputs = this.capInputs(a, b);
    const middle = this.middle();
    return {
      kind: "straight",
      c1: inputs ? inputs[0] : free(plan.c1),
      c2: inputs ? inputs[1] : free(plan.c2),
      width: plan.typed ?? mm(plan.width),
      dimension: plan.typed !== undefined,
      ...(middle ? { middle } : {}),
    };
  }
}

// ------------------------------------------------------------------------------------------------ arc slots

interface ArcPlan {
  center: Pt;
  /** The cap centres counter-clockwise from the first to the second, as the shape wants them. */
  cap1: PointInput;
  cap2: PointInput;
  k1: Pt;
  k2: Pt;
  radius: number;
  width: number;
  typed: Quantity | undefined;
  centerInput: PointInput;
}

/** The arc slots: the clicks give the centre arc (three points, or a centre and a sweep), the last one the width. */
export abstract class ArcSlotTool extends SlotTool {
  protected readonly clicks = 4;
  protected abstract readonly prompts: readonly [PromptId, PromptId, PromptId, PromptId];

  prompt(): PromptId {
    return this.prompts[Math.min(this.anchors.length, 3)]!;
  }

  /** The centre arc once its three points are known: the centre, its radius and the cap centres in counter-clockwise order; null before that. */
  protected abstract base(): { center: Pt; centerInput: PointInput; radius: number; k1: Pt; k2: Pt; cap1: PointInput; cap2: PointInput } | null;

  protected plan(): ArcPlan | null {
    const base = this.base();
    if (!base) return null;
    const p = this.anchorAt(3);
    const width = this.widthOf(p ? 2 * Math.abs(distance(p.at, base.center) - base.radius) : null);
    if (!width || !slotAroundArc(base.center, base.k1, base.k2, width.value / 2)) return null;
    return { ...base, width: width.value, typed: width.typed };
  }

  override preview(): SketchPreview | null {
    const first = this.anchors[0];
    if (!first) return null;
    const hints = this.anchorHints();
    const points = this.anchors.map((x) => tup(x.at));
    const base = this.base();
    const tail = this.pointerAt();
    if (!base) return tail ? { lines: [{ a: tup(first.at), b: tup(tail), construction: true }], points, hints } : { points, hints };
    // The centre arc as a guide until the width is being set.
    const guide = arcPreview(base.center, base.k1, base.k2, true);
    const plan = this.plan();
    const corners = plan ? slotAroundArc(base.center, base.k1, base.k2, plan.width / 2) : null;
    if (!plan || !corners) return { arcs: [guide], points, hints };
    return {
      arcs: [
        arcPreview(base.center, corners.outer1, corners.outer2),
        arcPreview(base.center, corners.inner1, corners.inner2),
        arcPreview(base.k1, corners.inner1, corners.outer1),
        arcPreview(base.k2, corners.outer2, corners.inner2),
        guide,
      ],
      points,
      hints,
    };
  }

  /** The third point must give an arc (the cap centres and it are not on a line, the sweep is not zero): a point that does not is not kept. */
  protected dropUnusableThird(): void {
    if (this.anchors.length === 3 && !this.base()) this.anchors = this.anchors.slice(0, 2);
  }

  protected widthField(): LiveField[] {
    const base = this.base();
    if (!base) return [];
    const plan = this.plan();
    const p = this.pointerAt() ?? base.k1;
    const u = unit(base.center, p);
    const w = plan?.width ?? 0;
    const inner = around(base.center, Math.atan2(u[1], u[0]), base.radius - w / 2);
    const outer = around(base.center, Math.atan2(u[1], u[0]), base.radius + w / 2);
    return [{ id: "width", value: w, dim: lengthAlong(inner, outer), at: outer, away: u }];
  }

  protected input(): SlotShapeInput | null {
    const plan = this.plan();
    if (!plan) return null;
    return { kind: "arc", center: plan.centerInput, cap1: plan.cap1, cap2: plan.cap2, width: plan.typed ?? mm(plan.width), dimension: plan.typed !== undefined };
  }
}

/** The arc slot through three points (the first two are the cap centres, the third lies on the centre arc). */
export abstract class ArcSlot3PBase extends ArcSlotTool {
  override async down(pointer: Pointer): Promise<void> {
    await super.down(pointer);
    this.dropUnusableThird();
  }

  protected base() {
    const [a, b] = this.anchors;
    const via = this.anchorAt(2);
    if (!a || !b || !via || this.anchors.length < 3) return null;
    const arc = arcThrough(a.at, b.at, via.at);
    if (!arc) return null;
    const [first, second] = arc.startsAt === "first" ? [a, b] : [b, a];
    return { center: arc.center, centerInput: free(arc.center), radius: arc.radius, k1: first.at, k2: second.at, cap1: first.input, cap2: second.input };
  }
}

/** The arc slot around a centre: the centre, the first cap centre, then the second one found by sweeping round the centre. */
export abstract class ArcSlotCenterBase extends ArcSlotTool {
  private readonly tracker = new SweepTracker();
  private sweeping = false;

  override reset(): void {
    super.reset();
    this.sweeping = false;
  }

  private beginSweep(): void {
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
    // The third click is the end of the centre arc: it is put on the circle, at the angle the sweep has reached.
    const c = this.anchors[0];
    const s = this.anchors[1];
    if (this.anchors.length === 3 && c && s) {
      const end = around(c.at, angleAt(c.at, s.at) + this.tracker.sweep, distance(c.at, s.at));
      this.anchors = [...this.anchors.slice(0, 2), { kind: "free", input: free(end), at: end }];
      this.dropUnusableThird();
    }
  }

  override async up(pointer: Pointer): Promise<void> {
    await super.up(pointer);
    this.beginSweep();
  }

  protected base() {
    const c = this.anchors[0];
    const s = this.anchors[1];
    if (!c || !s) return null;
    const radius = distance(c.at, s.at);
    if (!(radius > EPSILON_MM)) return null;
    // The sweep is fixed by the third click; before it, the pointer's sweep shows where the arc would run.
    const signed = this.anchors.length >= 3 ? this.tracker.sweep : this.sweeping ? this.tracker.sweep : 0;
    if (Math.abs(signed) < 1e-6 || this.anchors.length < 2) return null;
    const arc = sweptArc(c.at, radius, angleAt(c.at, s.at), signed);
    const end = around(c.at, angleAt(c.at, s.at) + signed, radius);
    const [first, second]: [Pt, Pt] = arc.startsAt === "first" ? [s.at, end] : [end, s.at];
    const [inputFirst, inputSecond] = arc.startsAt === "first" ? [s.input, free(end)] : [free(end), s.input];
    return { center: c.at, centerInput: c.input, radius, k1: first, k2: second, cap1: inputFirst, cap2: inputSecond };
  }
}
