// The offset tool: hover a curve and the chain that hangs on it lights up; a click picks it, the pointer chooses the side, the distance is a field at
// the geometry that starts at 10 mm (typing replaces it, the copies follow while typing); Enter or a click makes the copies as ONE undo step. Esc
// and the right mouse button take back what is not made yet and never leave the tool. The geometry is model/offset-math.ts, the edit is the
// modification model/sketch-modify/offset.ts.
//   - The chain: with the switch "chain" (a checkbox under the sketch palette, on at the start) a click offsets the clicked curve with every curve that
//     hangs on it; holding Shift while hovering and clicking turns the switch around for that click.
//   - Lines, arcs and circles are linked by an offset dimension (the number can be changed later, the copies follow). A chain with an ellipse, a spline
//     or a conic is offset as a fixed approximation that is not linked; the prompt says so before the click that makes it. The approximation is
//     worked out by the engine, so it is asked for before the edit and handed over (curveOpsThrough).
//   - A distance that makes a copy turn inside out or vanish is said at the field while it is typed (the text of the refusal offsetTooLarge), not
//     cut off silently.
import { mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import type { CurveOpsOutcome, EditOutcome, SketchView } from "../../../model/index.ts";
import { closedOffset } from "../../../model/closed-offset.ts";
import { curveGeometry } from "../../../model/curve-pieces.ts";
import { findChain, isElementary, offsetGauge, planOffset, sideTowards, type Chain, type OffsetPlan } from "../../../model/offset-math.ts";
import type { OffsetInput } from "../../../model/sketch-modify/offset.ts";
import { Invalid, invalidParts } from "../../../model/sketch-shape.ts";
import type { OffsetSpline } from "../../../engine/generated/protocol.ts";
import type { SketchHit, SketchPreview } from "../../../viewport/sketch/types.ts";
import { lengthAlong, tup } from "../arc-tool-parts.ts";
import { sub, type P } from "../geometry.ts";
import { BaseTool, curveOpsThrough, fieldNoteOf, modifyThrough, notifyOutcome, type DrawToolModule, type FieldNote, type LiveField, type Pointer, type PromptId, type ToolOption } from "../tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    offset: true;
  }
  interface DrawPromptIds {
    offsetPick: true;
    offsetDistance: true;
    offsetApprox: true;
  }
}

/** The distance a new offset starts with (lengths of tools start at 10 mm everywhere). */
export const DEFAULT_OFFSET_MM = 10;
/** The largest distance (mm) the approximation of an ellipse, spline or conic may be from the exact offset. */
export const APPROX_TOLERANCE_MM = 1e-3;

type Field = "offsetDistance";

/** The curve under a hit, with the place on it: what a click on it offsets. A text is included so that a click on it is refused with its reason. */
const OFFSET_HITS: ReadonlySet<string> = new Set(["line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic", "text"]);

function curveHit(hit: SketchHit | null): { id: string; at: P } | null {
  if (!hit || !OFFSET_HITS.has(hit.kind) || !("id" in hit)) return null;
  return { id: hit.id, at: "u" in hit ? [hit.u, hit.v] : [0, 0] };
}

/** The outcome of a refusal that comes before the edit, so the tool's one reporting path (ctx.run) shows it like every other refusal. */
function refused(e: Invalid): EditOutcome {
  return { ok: false, reason: "invalid", message: e.message, ...invalidParts(e) };
}

/** What a failed curveOps (the approximation) means as a refusal of the offset. */
function approxRefusal(out: Exclude<CurveOpsOutcome<OffsetSpline>, { ok: true }>): EditOutcome {
  if (out.reason === "engine") return { ok: false, reason: "engine", error: out.error };
  // A limit the engine refused at (the sketch is too large for it): the offset cannot be approximated, the engine's text stays in the English message.
  if (out.reason === "limit") return { ok: false, reason: "invalid", message: `The offset of the curve could not be approximated: ${out.error.message}`, code: "offsetApproxFailed" };
  const { problem } = out;
  const values = problem.values ?? {};
  if (problem.code === "offset_too_large") {
    // The engine names the smallest radius of curvature on the side the copy goes to: any distance below it passes this check. Without a
    // usable radius the refusal names no number.
    const radius = values["minRadius"];
    const message = `The offset is too large: ${problem.message}`;
    if (typeof radius === "number" && Number.isFinite(radius) && radius > 0) return { ok: false, reason: "invalid", message, code: "offsetTooLargeMax", params: { limit: radius } };
    return { ok: false, reason: "invalid", message, code: "offsetTooLarge" };
  }
  if (problem.code === "kernel_failed") {
    // The two causes the engine knows: a spline with a corner (no tangent there) and a curve that is too long or winds too much to be approximated.
    const error = values["maxError"] !== undefined ? ` (largest error ${values["maxError"]} mm, allowed ${values["tolerance"] ?? APPROX_TOLERANCE_MM} mm)` : "";
    return { ok: false, reason: "invalid", message: `The offset of the curve could not be approximated accurately enough${error}. A spline with a corner, or a very long or winding spline, cannot be offset. ${problem.message}`, code: "offsetApproxFailed" };
  }
  return { ok: false, reason: "invalid", message: problem.message };
}

interface Picked {
  curve: string;
  chain: Chain;
  /** Whether the click took the whole chain. */
  chainOn: boolean;
  /** Where on the curve it was clicked: the field is measured there. */
  foot: P;
}

type Evaluated = { plan: OffsetPlan; side: 1 | -1 } | { error: Invalid; side: 1 | -1 };

export class OffsetTool extends BaseTool {
  readonly id = "offset" as const;
  override readonly typed = new TypedFields<Field>([{ id: "offsetDistance", kind: "length", sign: "positive" }], () => this.ctx.settings?.(), () => this.ctx.scope?.());
  /** The switch "chain": offset the whole chain (default) or only the clicked curve. Shift while hovering and clicking turns it around. */
  chain = true;

  /** The switch "chain" is a checkbox under the sketch palette while the tool is active. */
  override options(): readonly ToolOption[] {
    return [{ id: "chain", checked: this.chain, set: (on) => this.setChain(on) }];
  }

  /** Sets the switch; a curve that is picked already takes the new setting at once (its chain is found again). */
  setChain(on: boolean): void {
    this.chain = on;
    this.hovered = null;
    this.memo = null;
    const picked = this.picked;
    if (!picked || picked.chainOn === on) return;
    try {
      this.picked = { ...picked, chain: findChain(this.ctx.view(), picked.curve, on), chainOn: on };
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
    }
  }

  private cursor: Pointer | null = null;
  private picked: Picked | null = null;
  private toward: P | null = null;
  private hovered: { curve: string; chainOn: boolean; view: SketchView; ids: string[] } | null = null;
  private working = false;
  private memo: { view: SketchView; key: string; value: Evaluated } | null = null;

  private useChain(pointer: Pointer | null): boolean {
    return pointer?.shift ? !this.chain : this.chain;
  }

  inProgress(): boolean {
    return this.picked !== null;
  }

  prompt(): PromptId {
    if (!this.picked) return "offsetPick";
    return this.picked.chain.links.some((l) => !isElementary(l.kind)) ? "offsetApprox" : "offsetDistance";
  }

  reset(): void {
    this.picked = null;
    this.toward = null;
    this.hovered = null;
    this.memo = null;
    this.typed.close();
  }

  override highlight(): string[] {
    if (this.picked) return this.picked.chain.links.map((l) => l.id);
    return this.hovered ? [...this.hovered.ids] : [];
  }

  override typedChanged(): void {
    this.memo = null;
  }

  // ------------------------------------------------------------------------------------------------ what is shown

  /** The distance the tool has now: the typed one, else the start value. A wrong text keeps the start value (the field holds the message). */
  private distance(): Quantity {
    const p = this.read();
    return p === null || p === "wrong" ? mm(DEFAULT_OFFSET_MM) : p;
  }

  /** What the text reads as: the typed distance, null for nothing typed, "wrong" for a text that is no distance (the session shows that error). */
  private read(): Quantity | null | "wrong" {
    const p = this.typed.parse("offsetDistance");
    if (p === null) return null;
    return p.ok && "value" in p ? p.value : "wrong";
  }

  private evaluate(distance: Quantity): Evaluated | null {
    const picked = this.picked;
    if (!picked) return null;
    const view = this.ctx.view();
    const at = this.toward ?? picked.foot;
    const key = `${at[0]}|${at[1]}|${distance.value}|${picked.curve}|${picked.chainOn}`;
    if (this.memo && this.memo.view === view && this.memo.key === key) return this.memo.value;
    const side = sideTowards(view, picked.chain, at);
    let value: Evaluated;
    try {
      value = { plan: planOffset(view, picked.chain, distance.value, side), side };
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
      value = { error: e, side };
    }
    this.memo = { view, key, value };
    return value;
  }

  /** The field's own message while the distance is typed (the seam of tool.ts, Tool.fieldNote): why the copies cannot be made at this distance. */
  override fieldNote(id: string): FieldNote | null {
    if (id !== "offsetDistance") return null;
    const ev = this.evaluate(this.distance());
    return ev && "error" in ev ? fieldNoteOf(ev.error) : null;
  }

  override preview(): SketchPreview | null {
    const ev = this.evaluate(this.distance());
    if (!ev || "error" in ev) return null;
    const out: Required<Pick<SketchPreview, "lines" | "arcs" | "circles">> = { lines: [], arcs: [], circles: [] };
    for (const c of ev.plan.copies) {
      const flag = c.construction ? { construction: true } : {};
      if (c.kind === "line") out.lines.push({ a: tup(c.a.at), b: tup(c.b.at), ...flag });
      else if (c.kind === "circle") out.circles.push({ c: tup(c.centreAt), r: c.radius, ...flag });
      else {
        const start = Math.atan2(c.start.at[1] - c.centreAt[1], c.start.at[0] - c.centreAt[0]);
        const end = Math.atan2(c.end.at[1] - c.centreAt[1], c.end.at[0] - c.centreAt[0]);
        out.arcs.push({ c: tup(c.centreAt), r: c.radius, start, end: start + ((((end - start) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)), ...flag });
      }
    }
    return out;
  }

  override liveFields(): LiveField[] {
    const picked = this.picked;
    if (!picked) return [];
    const distance = this.distance();
    const ev = this.evaluate(distance);
    const side = ev?.side ?? 1;
    const view = this.ctx.view();
    const start = picked.chain.links[picked.chain.start]!;
    const gauge = offsetGauge(view, start, picked.foot, side * distance.value);
    let from: P;
    let to: P;
    if (gauge) {
      from = gauge.from;
      to = gauge.to;
    } else {
      // A curve that is no line, arc or circle: measured from where it was clicked towards the pointer's side.
      const at = this.toward ?? picked.foot;
      const d = sub(at, picked.foot);
      const l = Math.hypot(d[0], d[1]);
      const dir: P = l > 1e-9 ? [d[0] / l, d[1] / l] : [0, 1];
      from = picked.foot;
      to = [from[0] + dir[0] * distance.value, from[1] + dir[1] * distance.value];
    }
    const l = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return [{ id: "offsetDistance", value: distance.value, dim: lengthAlong(from, to), at: to, away: l > 1e-9 ? [(to[0] - from[0]) / l, (to[1] - from[1]) / l] : [0, 1] }];
  }

  // ------------------------------------------------------------------------------------------------ pointer and keys

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
    if (this.picked) {
      this.toward = pointer.at;
      return;
    }
    const hit = curveHit(pointer.hit);
    const chainOn = this.useChain(pointer);
    if (!hit) {
      this.hovered = null;
      return;
    }
    const view = this.ctx.view();
    if (this.hovered?.curve === hit.id && this.hovered.chainOn === chainOn && this.hovered.view === view) return;
    try {
      this.hovered = { curve: hit.id, chainOn, view, ids: findChain(view, hit.id, chainOn).links.map((l) => l.id) };
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
      this.hovered = null;
    }
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    if (this.picked) {
      this.toward = pointer.at;
      await this.commit();
      return;
    }
    const hit = curveHit(pointer.hit);
    if (!hit) return;
    const chainOn = this.useChain(pointer);
    let chain: Chain;
    try {
      chain = findChain(this.ctx.view(), hit.id, chainOn);
    } catch (e) {
      if (!(e instanceof Invalid)) throw e;
      await this.ctx.run({ kind: "offset" }, () => Promise.resolve(refused(e)));
      return;
    }
    this.picked = { curve: hit.id, chain, chainOn, foot: hit.at };
    this.toward = pointer.at;
    this.hovered = null;
    this.memo = null;
  }

  override async commitTyped(): Promise<void> {
    if (!this.picked || !this.typed.hasValues) return;
    await this.commit();
  }

  /** Enter while no field is open: the offset with the start distance. */
  async finish(): Promise<void> {
    if (this.picked) await this.commit();
  }

  /** Makes the copies. A refusal is shown by ctx.run and leaves the tool as it is, so the distance can be changed and tried again. */
  private async commit(): Promise<void> {
    const picked = this.picked;
    if (!picked || this.working || this.ctx.editor.grouping) return;
    if (this.read() === "wrong") return;
    const distance = this.distance();
    const ev = this.evaluate(distance);
    if (!ev) return;
    this.working = true;
    try {
      if ("error" in ev) {
        await this.ctx.run({ kind: "offset" }, () => Promise.resolve(refused(ev.error)));
        return;
      }
      const at = this.toward ?? picked.foot;
      const view = this.ctx.view();
      const input: OffsetInput = { curve: picked.curve, chain: picked.chainOn, distance, toward: { x: at[0], y: at[1] }, ...(view.projected ? { projected: view.projected } : {}) };
      if (ev.plan.approx.length > 0) {
        const approx: Record<string, OffsetSpline> = {};
        for (const need of ev.plan.approx) {
          const answer = await curveOpsThrough(this.ctx, { op: "offsetApprox", curve: need.curve, distance: need.distance, tolerance: APPROX_TOLERANCE_MM });
          if (!answer.ok) {
            await this.ctx.run({ kind: "offset" }, () => Promise.resolve(approxRefusal(answer)));
            return;
          }
          // A closed spline has no ends, and its copy gets none either.
          const source = curveGeometry(view, need.curve);
          approx[need.curve] = (source && closedOffset(source, need.distance, APPROX_TOLERANCE_MM)) ?? answer.value;
        }
        input.approx = approx;
      }
      const outcome = await this.ctx.run({ kind: "offset" }, () => modifyThrough(this.ctx, "offset", input));
      if (outcome.ok) {
        const notLinked = !ev.plan.linked;
        this.typed.close();
        this.reset();
        this.ctx.done();
        // After done(), which goes back to selecting and clears a notice: the copy of an ellipse, a spline or a conic does not follow its source,
        // and where such a copy meets its neighbour at a corner the contour of the copies may be open (the notes of the offset).
        notifyOutcome(this.ctx, outcome, notLinked ? ["approxNotLinked"] : []);
      }
    } finally {
      this.working = false;
    }
  }
}

const offset: DrawToolModule<"offset"> = {
  id: "offset",
  glyph: "toolOffset",
  draws: false,
  order: 220,
  repeatable: true,
  toolbar: { group: "modify", button: true, family: "offset" },
  create: (ctx) => new OffsetTool(ctx),
};

export default offset;
