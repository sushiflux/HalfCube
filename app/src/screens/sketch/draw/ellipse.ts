// The ellipse tool: the centre, then the end of the first axis (its direction and radius), then how far the second axis reaches. The
// first axis is the major one while the third click stays inside it; pulling the third click beyond it turns the roles round (the
// ellipse is then longer across the first axis), so there is no way to draw a circle by accident: the radii always differ.
// The two radii can be typed (the fields are "Radius 1" and "Radius 2", not "major" and "minor", because which one is the major radius is
// decided by their size); a typed value becomes a driving dimension of the radius it ends up as.
import { mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import { MIN_MINOR_RADIUS_MM, MIN_RADIUS_GAP_MM, type EllipseShapeInput } from "../../../model/sketch-shapes/ellipse.ts";
import type { LiveDimension, SketchPreview } from "../../../viewport/sketch/types.ts";
import { liveLine } from "../field-layout.ts";
import { mid, sub, type P } from "../geometry.ts";
import { MultiPointTool } from "../multi-point-tool.ts";
import type { Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, PromptId } from "../tool.ts";
import { EPSILON_MM } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    ellipse: true;
  }
  interface DrawPromptIds {
    ellipseCentre: true;
    ellipseAxis: true;
    ellipseAcross: true;
  }
}

/** An ellipse the tool will draw, from its centre, the end of the first axis and the radius across it. */
export interface EllipseGeometry {
  center: P;
  /** Major and minor radius, a > b. */
  a: number;
  b: number;
  /** The direction of the major axis, radians. */
  angle: number;
  majorEnd: P;
  /** The end of the minor axis, a quarter turn counter-clockwise from majorEnd. */
  minorEnd: P;
  /** The second axis is the longer one: the end the user placed first is the minor end. */
  swapped: boolean;
}

/**
 * The ellipse for a centre, the end of the first axis and the radius across it. `clamp` keeps the radii apart by a small share of the
 * first radius (a pointer that comes near the circle stays an ellipse); without it the numbers are taken as they are and the shape
 * refuses equal radii with its reason (values the user typed). Null when the first axis or the radius is too small.
 */
export function ellipseOf(center: P, axisEnd: P, across: number, clamp = true): EllipseGeometry | null {
  const d = sub(axisEnd, center);
  const r1 = Math.hypot(d[0], d[1]);
  if (!(r1 >= MIN_MINOR_RADIUS_MM) || !(across >= MIN_MINOR_RADIUS_MM)) return null;
  const gap = clamp ? Math.max(r1 * 1e-3, 2 * MIN_RADIUS_GAP_MM) : 0;
  const u: P = [d[0] / r1, d[1] / r1];
  if (across > r1 + gap) {
    // Longer across the first axis: the major axis runs a quarter turn clockwise from it, and the first end is the minor end.
    const w: P = [u[1], -u[0]];
    return { center, a: across, b: r1, angle: Math.atan2(w[1], w[0]), majorEnd: [center[0] + w[0] * across, center[1] + w[1] * across], minorEnd: axisEnd, swapped: true };
  }
  const b = clamp ? Math.min(across, r1 - gap) : across;
  if (!(b >= MIN_MINOR_RADIUS_MM)) return null;
  return { center, a: r1, b, angle: Math.atan2(u[1], u[0]), majorEnd: axisEnd, minorEnd: [center[0] - u[1] * b, center[1] + u[0] * b], swapped: false };
}

const free = (at: P): Anchor => ({ kind: "free", input: { x: at[0], y: at[1] }, at });

interface Axis {
  anchor: Anchor;
  /** The radius typed for the first axis, kept with its formula. */
  typed?: Quantity;
}

/** A live linear dimension with its measuring line on the given side (a unit vector across it). */
function withNormal(dim: LiveDimension, n: P): LiveDimension {
  return dim.shape === "linear" ? { ...dim, n: [n[0], n[1]] } : dim;
}

export class EllipseTool extends MultiPointTool {
  readonly id = "ellipse" as const;
  protected readonly clicks = 3;
  override readonly typed = new TypedFields(
    [
      { id: "radius1", kind: "length", sign: "positive" },
      { id: "radius2", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );
  /** The first radius when it was typed and confirmed with Enter before the third click (its field is closed then). */
  private lockedRadius1: Quantity | undefined;
  private stageSeen = 0;

  prompt(): PromptId {
    return this.anchors.length === 0 ? "ellipseCentre" : this.anchors.length === 1 ? "ellipseAxis" : "ellipseAcross";
  }

  override reset(): void {
    super.reset();
    this.lockedRadius1 = undefined;
    this.stageSeen = 0;
  }

  /** The end of the first axis: the second click, or the pointer; a typed first radius sets its length along that direction. */
  private axis(): Axis | null {
    const centre = this.anchors[0];
    const base = this.anchorAt(1);
    if (!centre || !base) return null;
    const typed = this.typed.value("radius1");
    const d = sub(base.at, centre.at);
    const len = Math.hypot(d[0], d[1]);
    if (typed) {
      const dir: P = len > EPSILON_MM ? [d[0] / len, d[1] / len] : [1, 0];
      return { anchor: free([centre.at[0] + dir[0] * typed.value, centre.at[1] + dir[1] * typed.value]), typed };
    }
    if (len < EPSILON_MM) return null;
    return { anchor: base, ...(this.lockedRadius1 ? { typed: this.lockedRadius1 } : {}) };
  }

  /** The radius across the first axis: how far the pointer is from the line of the axis, or the typed value. */
  private across(axis: Axis): { value: number; typed?: Quantity } | null {
    const centre = this.anchors[0];
    if (!centre || this.anchors.length < 2) return null;
    const typed = this.typed.value("radius2");
    if (typed) return { value: typed.value, typed };
    const p = this.pointerAt();
    if (!p) return null;
    const d = sub(axis.anchor.at, centre.at);
    const len = Math.hypot(d[0], d[1]);
    if (!(len > EPSILON_MM)) return null;
    const q = sub(p, centre.at);
    return { value: Math.abs(d[0] * q[1] - d[1] * q[0]) / len };
  }

  private geometry(): { g: EllipseGeometry; axis: Axis; across: { value: number; typed?: Quantity } } | null {
    const axis = this.axis();
    const across = axis ? this.across(axis) : null;
    const centre = this.anchors[0];
    if (!axis || !across || !centre) return null;
    const g = ellipseOf(centre.at, axis.anchor.at, across.value, across.typed === undefined);
    return g ? { g, axis, across } : null;
  }

  override preview(): SketchPreview | null {
    const centre = this.anchors[0];
    if (!centre) return null;
    const hints = this.anchorHints();
    const c: [number, number] = [centre.at[0], centre.at[1]];
    const full = this.geometry();
    if (full) {
      const { g } = full;
      return {
        lines: [{ a: c, b: [g.majorEnd[0], g.majorEnd[1]], construction: true }],
        ellipses: [{ c, a: g.a, b: g.b, angle: g.angle }],
        points: [c],
        hints,
      };
    }
    const axis = this.anchors.length < 2 ? this.axis() : null;
    if (axis) return { lines: [{ a: c, b: [axis.anchor.at[0], axis.anchor.at[1]], construction: true }], points: [c], hints };
    return { points: [c], hints };
  }

  override liveFields(): LiveField[] {
    const centre = this.anchors[0];
    if (!centre) return [];
    const stage = this.anchors.length;
    // A new stage: the field the user is most likely to type into next has the keyboard first; at the first stage only radius 1 exists.
    if (stage !== this.stageSeen) {
      this.stageSeen = stage;
      if (!this.typed.isOpen) this.typed.selected = stage >= 2 ? "radius2" : "radius1";
    }
    if (stage < 2 && !this.typed.isOpen) this.typed.selected = "radius1";
    const axis = this.axis();
    const fields: LiveField[] = [];
    const pxPerMm = this.ctx.pxPerMm();
    if (axis) {
      const to = axis.anchor.at;
      const v = sub(to, centre.at);
      const len = Math.hypot(v[0], v[1]);
      // The line of the first radius stands on the clockwise side of its axis: the second axis lies on the other side, so the two lines and their
      // numbers never meet in the quarter between the axes (the numbers lay on top of each other there).
      const dim = withNormal(liveLine(centre.at, to, pxPerMm).length, len > EPSILON_MM ? [v[1] / len, -v[0] / len] : [0, -1]);
      const away: P = len > EPSILON_MM ? [-v[1] / len, v[0] / len] : [0, 1];
      fields.push({ id: "radius1", value: len, dim, at: mid(centre.at, to), away, either: true });
    }
    const full = this.geometry();
    if (full && stage >= 2) {
      // The second radius is shown along the second axis (a quarter turn from the first one, on the side of the pointer).
      const { g } = full;
      const end = g.swapped ? g.majorEnd : g.minorEnd;
      const second = g.swapped ? g.a : g.b;
      const v = sub(end, centre.at);
      const len = Math.hypot(v[0], v[1]);
      const away: P = len > EPSILON_MM ? [-v[1] / len, v[0] / len] : [0, 1];
      // The line of the second radius stands on the side of its axis that turns away from the first axis.
      const first = axis ? sub(axis.anchor.at, centre.at) : ([1, 0] as P);
      const across: P = len > EPSILON_MM ? [v[1] / len, -v[0] / len] : [0, -1];
      const outward: P = across[0] * first[0] + across[1] * first[1] > 0 ? [-across[0], -across[1]] : across;
      fields.push({ id: "radius2", value: second, dim: withNormal(liveLine(centre.at, end, pxPerMm).length, outward), at: mid(centre.at, end), away, either: true });
    }
    return fields;
  }

  /** Enter with typed values: the first radius fixes the second click and goes on to the third; the second radius finishes the ellipse. */
  override async commitTyped(): Promise<void> {
    if (this.anchors.length === 1) {
      const typed = this.typed.value("radius1");
      const axis = typed ? this.axis() : null;
      if (!typed || !axis) return;
      this.anchors = [...this.anchors, axis.anchor];
      this.lockedRadius1 = typed;
      this.typed.close();
      this.typed.selected = "radius2";
      return;
    }
    await super.commitTyped();
  }

  protected async commit(): Promise<void> {
    const centre = this.anchors[0];
    const full = this.geometry();
    if (!centre || !full) {
      // Nothing to draw yet (the pointer is on the axis line): the third click is not kept, so the next one is the third again.
      this.anchors = this.anchors.slice(0, this.clicks - 1);
      return;
    }
    const { g, axis, across } = full;
    // The typed values follow the radius they ended up as: the longer one is the major radius, whichever field it was typed in.
    const major = g.swapped ? across.typed : axis.typed;
    const minor = g.swapped ? axis.typed : across.typed;
    const dimensions: NonNullable<EllipseShapeInput["dimensions"]> = {};
    if (major) dimensions.major = major;
    if (minor) dimensions.minor = minor;
    const input: EllipseShapeInput = {
      center: centre.input,
      majorEnd: g.swapped ? { x: g.majorEnd[0], y: g.majorEnd[1] } : axis.anchor.input,
      minor: g.swapped ? { end: axis.anchor.input } : { radius: mm(g.b) },
      ...(Object.keys(dimensions).length > 0 ? { dimensions } : {}),
    };
    const outcome = await this.ctx.run({ kind: "ellipse" }, () => this.ctx.editor.addShape("ellipse", input));
    this.typed.close();
    this.reset();
    if (outcome.ok) this.ctx.done();
  }
}

const ellipse: DrawToolModule<"ellipse"> = {
  id: "ellipse",
  glyph: "toolEllipse",
  draws: true,
  order: 70,
  repeatable: true,
  toolbar: { group: "create", family: "curve" },
  create: (ctx) => new EllipseTool(ctx),
};

export default ellipse;
