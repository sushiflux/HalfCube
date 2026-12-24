// The base of the tools that round or chamfer corners (modify/fillet.ts and the three chamfer tools): which corners are chosen, how a corner is picked, what the
// rubber band and the value fields show, and how everything is made as ONE modification (one undo step). What differs is the maths and the values, which each
// tool says (evaluate, modify).
//
// Choosing (nothing is made before Enter or a click on empty space):
//   - a click on the point where exactly two curves end takes that corner; or
//   - a click on a curve, then on a second curve, takes the corner of the two (the first one picked is the first curve of the corner: the first length of
//     a chamfer with two lengths belongs to it). The place clicked on each curve says which part of it stays.
//   - a click on a chosen corner takes it out again; more corners can be added, and all of them get the same values.
// The value (radius, length ...) is a field at the geometry that starts at 10 mm (the angle at 45 degrees); typing replaces it and the rubber band follows.
// A value that does not fit says why at its field, in red, and Enter and a click do nothing until it fits. Enter, the click on empty space or a click
// while a value is typed makes the corners; Esc and the right mouse button take back what is chosen and never leave the tool.
import { idNumber } from "../../document/id-number.ts";
import { curveGeometry, parameterRange, type CurveGeom } from "../../model/curve-pieces.ts";
import type { EditOutcome, SketchView } from "../../model/index.ts";
import { modifyRefusal } from "../../model/curve-rewrite.ts";
import { cornerAtPoint, farPicks, type CornerCut, type LargestFillet } from "../../model/fillet-math.ts";
import { invalidParts, type Invalid } from "../../model/sketch-shape.ts";
import type { SketchHit, SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import { sketchOfView } from "./transform-tool.ts";
import { previewOfPiece } from "./cut-tool.ts";
import { BaseTool, fieldNoteOf, notifyOutcome, type EditAction, type FieldNote, type LiveField, type Pointer, type PromptId, type ToolLimit } from "./tool.ts";

/** A corner as it was picked: the two curves and the places clicked on them (sketch coordinates). */
export interface PickedCorner {
  readonly a: string;
  readonly b: string;
  readonly pickA: P;
  readonly pickB: P;
}

/** What one corner shows: what it adds to the rubber band, the value fields standing at it, and the refusal when its values do not fit. */
export interface CornerOutcome {
  readonly preview?: SketchPreview;
  readonly fields: readonly LiveField[];
  /** The refusal and the id of the field it is about. */
  readonly error?: { readonly invalid: Invalid; readonly field: string };
}

/** The kinds of hit that are a curve a corner can be made of (a text and the like are refused with their reason). */
const CORNER_HITS: ReadonlySet<string> = new Set(["line", "arc", "ellipseArc", "spline", "conic", "circle", "ellipse", "text"]);

const curveHit = (hit: SketchHit | null): { id: string; at: P } | null =>
  hit && CORNER_HITS.has(hit.kind) && "id" in hit ? { id: hit.id, at: "u" in hit ? [hit.u, hit.v] : [0, 0] } : null;

/** The number in an id ("l12" is 12), to put two curves in the order they were made. */
const numberOf = (id: string): number => idNumber(id) ?? 0;

/** The outcome of a refusal that comes before the edit, so the tool's one reporting path (ctx.run) shows it like every other refusal. */
export function refusedOutcome(e: Invalid): EditOutcome {
  return { ok: false, reason: "invalid", message: e.message, ...invalidParts(e) };
}

/**
 * What a corner takes away of its two curves, for the preview (SketchPreview.removing): the stretch between the new end and the old end of each
 * curve that does not become longer. Empty when nothing goes.
 */
export function removingPreview(view: SketchView, cuts: readonly { id: string; cut: CornerCut }[]): Pick<SketchPreview, "removing"> {
  const out: NonNullable<SketchPreview["removing"]> = {};
  let any = false;
  for (const { id, cut } of cuts) {
    if (cut.extended) continue;
    const g = curveGeometry(view, id);
    if (!g) continue;
    const range = parameterRange(g);
    let piece: SketchPreview;
    try {
      piece = cut.goneEnd === "start" ? previewOfPiece(g, range.lo, cut.t) : previewOfPiece(g, cut.t, range.hi);
    } catch (e) {
      // A stretch without length (the corner is at the end already) has nothing to show.
      if (e instanceof RangeError) continue;
      throw e;
    }
    for (const key of ["lines", "circles", "arcs", "ellipses", "ellipseArcs", "polylines"] as const) {
      if (piece[key]) {
        (out[key] as unknown[] | undefined) = [...((out[key] as unknown[] | undefined) ?? []), ...(piece[key] as unknown[])];
        any = true;
      }
    }
  }
  return any ? { removing: out } : {};
}

const merge = (previews: readonly (SketchPreview | undefined)[]): SketchPreview | null => {
  const out: SketchPreview = {};
  let any = false;
  for (const p of previews) {
    if (!p) continue;
    any = true;
    for (const key of ["lines", "arcs", "points", "polylines"] as const) {
      if (p[key]) (out[key] as unknown[] | undefined) = [...((out[key] as unknown[] | undefined) ?? []), ...(p[key] as unknown[])];
    }
    if (p.removing) {
      const gone: NonNullable<SketchPreview["removing"]> = out.removing ?? {};
      for (const key of ["lines", "circles", "arcs", "ellipses", "ellipseArcs", "polylines"] as const) {
        if (p.removing[key]) (gone[key] as unknown[] | undefined) = [...((gone[key] as unknown[] | undefined) ?? []), ...(p.removing[key] as unknown[])];
      }
      out.removing = gone;
    }
  }
  return any ? out : null;
};

export abstract class CornerTool extends BaseTool {
  protected abstract readonly action: EditAction;
  protected abstract readonly prompts: { pick: PromptId; second: PromptId; values: PromptId };
  /** The ids of the typed fields, first to last (the refusal of a value without a field of its own shows at the first). */
  protected abstract readonly fieldIds: readonly string[];

  /** The corners chosen. */
  protected corners: PickedCorner[] = [];
  /** The first curve of a corner that is being picked. */
  private first: { id: string; at: P } | null = null;
  /** The corner under the pointer, shown as it would be made before it is clicked. */
  private hovered: PickedCorner | null = null;
  private hoveredIds: string[] = [];
  private working = false;
  private memo: { view: SketchView; key: string; value: CornerOutcome[] } | null = null;
  /** The largest value for the chosen corners: kept per sketch and per set of corners (the value itself is no part of it, so typing or sliding asks nothing). */
  private limitMemo: { view: SketchView; key: string; value: LargestFillet } | null = null;
  /** The pointer is on "Ecke 2 begrenzt": that corner's curves are lit up. */
  private limitHover = false;

  /** The values as the fields stand (typed or at their start), as text, for the memo. */
  protected abstract valueKey(): string;
  /** One outcome per corner, the corners planned one after the other. */
  protected abstract evaluate(view: SketchView, corners: readonly PickedCorner[]): CornerOutcome[];
  /** Makes the corners as one modification. */
  protected abstract modify(corners: readonly PickedCorner[]): Promise<EditOutcome>;
  /** Some field holds text that does not read as a value (the session shows that error at the field). */
  protected abstract textWrong(): boolean;
  /** The typed field whose largest value is searched; absent: the tool has no limit. */
  protected readonly limitField?: string;
  /** The largest value of that number for these corners (an answer per sketch and set of corners, see `limit`). */
  protected searchLimit?(view: SketchView, corners: readonly PickedCorner[]): LargestFillet;
  /** The value the number has now (mm): typed, else its start value. */
  protected currentValue?(): number;

  inProgress(): boolean {
    return this.corners.length > 0 || this.first !== null;
  }

  prompt(): PromptId {
    if (this.corners.length > 0) return this.prompts.values;
    return this.first ? this.prompts.second : this.prompts.pick;
  }

  reset(): void {
    this.corners = [];
    this.first = null;
    this.hovered = null;
    this.hoveredIds = [];
    this.memo = null;
    this.limitMemo = null;
    this.limitHover = false;
    this.typed?.close();
  }

  override typedChanged(): void {
    this.memo = null;
  }

  override highlight(): string[] {
    const lit = this.limitHover ? this.limitedCorner() : null;
    return [...new Set([...this.corners.flatMap((c) => [c.a, c.b]), ...(this.first ? [this.first.id] : []), ...this.hoveredIds, ...(lit ? [lit.a, lit.b] : [])])];
  }

  /** The largest value for the chosen corners, searched once per sketch and set of corners (null for a tool without a limit or with nothing chosen). */
  private largest(): LargestFillet | null {
    if (!this.searchLimit || !this.limitField || !this.currentValue || this.corners.length === 0) return null;
    const view = this.ctx.view();
    const key = this.corners.map((c) => `${c.a}:${c.b}:${c.pickA.join(",")}:${c.pickB.join(",")}`).join(";");
    if (!this.limitMemo || this.limitMemo.view !== view || this.limitMemo.key !== key) this.limitMemo = { view, key, value: this.searchLimit(view, this.corners) };
    return this.limitMemo.value;
  }

  /** The corner that sets the limit, when several are chosen. */
  private limitedCorner(): PickedCorner | null {
    const largest = this.largest();
    if (!largest || this.corners.length < 2 || (largest.state !== "found" && largest.state !== "none")) return null;
    return this.corners[largest.corner] ?? null;
  }

  limit(): ToolLimit | null {
    const largest = this.largest();
    if (!largest || !this.limitField || !this.currentValue) return null;
    return { field: this.limitField, largest, value: this.currentValue(), corners: this.corners.length, hot: this.limitHover && this.limitedCorner() !== null };
  }

  hoverLimit(on: boolean): void {
    this.limitHover = on;
  }

  // ------------------------------------------------------------------------------------------------ what is shown

  private outcomes(extra: PickedCorner | null = null): CornerOutcome[] {
    const view = this.ctx.view();
    const all = extra ? [...this.corners, extra] : this.corners;
    if (all.length === 0) return [];
    const key = `${this.valueKey()}|${all.map((c) => `${c.a}:${c.b}:${c.pickA.join(",")}:${c.pickB.join(",")}`).join(";")}`;
    if (this.memo && this.memo.view === view && this.memo.key === key) return this.memo.value;
    const value = this.evaluate(view, all);
    this.memo = { view, key, value };
    return value;
  }

  override preview(): SketchPreview | null {
    return merge(this.outcomes(this.hovered && !this.corners.some((c) => this.same(c, this.hovered!)) ? this.hovered : null).map((o) => o.preview));
  }

  override liveFields(): LiveField[] {
    const first = this.corners.length > 0 ? this.outcomes()[0] : undefined;
    return first ? [...first.fields] : [];
  }

  /** The refusal of the first corner whose values do not fit, shown at the field it is about. */
  override fieldNote(id: string): FieldNote | null {
    if (this.corners.length === 0) return null;
    const error = this.outcomes().find((o) => o.error)?.error;
    if (!error) return null;
    const field = this.fieldIds.includes(error.field) ? error.field : this.fieldIds[0];
    return field === id ? fieldNoteOf(error.invalid) : null;
  }

  // ------------------------------------------------------------------------------------------------ choosing

  private same(a: PickedCorner, b: PickedCorner): boolean {
    return (a.a === b.a && a.b === b.b) || (a.a === b.b && a.b === b.a);
  }

  private pointCorner(view: SketchView, pointId: string): PickedCorner | null {
    const pair = cornerAtPoint(view, pointId);
    if (!pair) return null;
    const [a, b] = [...pair].sort((x, y) => numberOf(x) - numberOf(y)) as [string, string];
    const ga: CurveGeom | null = curveGeometry(view, a);
    const gb: CurveGeom | null = curveGeometry(view, b);
    if (!ga || !gb) return null;
    const [pickA, pickB] = farPicks(ga, gb);
    return { a, b, pickA, pickB };
  }

  private refusalOf(view: SketchView, id: string): Invalid | null {
    return modifyRefusal(sketchOfView(view), id);
  }

  override hover(pointer: Pointer): void {
    const view = this.ctx.view();
    this.hovered = null;
    this.hoveredIds = [];
    const hit = pointer.hit;
    if (hit?.kind === "point") {
      const c = this.pointCorner(view, hit.id);
      if (c) {
        this.hovered = c;
        this.hoveredIds = [c.a, c.b];
      }
      return;
    }
    const curve = curveHit(hit);
    if (!curve || this.refusalOf(view, curve.id)) return;
    if (!this.first) {
      this.hoveredIds = [curve.id];
      return;
    }
    if (curve.id === this.first.id) return;
    this.hovered = { a: this.first.id, b: curve.id, pickA: this.first.at, pickB: curve.at };
    this.hoveredIds = [curve.id];
  }

  private addCorner(c: PickedCorner): void {
    const at = this.corners.findIndex((x) => this.same(x, c));
    if (at >= 0) this.corners.splice(at, 1);
    else this.corners.push(c);
    this.first = null;
    this.hovered = null;
    this.memo = null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    const view = this.ctx.view();
    const hit = pointer.hit;
    if (hit?.kind === "point") {
      const c = this.pointCorner(view, hit.id);
      if (c) this.addCorner(c);
      return;
    }
    const curve = curveHit(hit);
    if (curve) {
      const refusal = this.refusalOf(view, curve.id);
      if (refusal) {
        await this.ctx.run(this.action, () => Promise.resolve(refusedOutcome(refusal)));
        return;
      }
      if (!this.first) {
        this.first = { id: curve.id, at: curve.at };
        this.hovered = null;
      } else if (this.first.id !== curve.id) {
        this.addCorner({ a: this.first.id, b: curve.id, pickA: this.first.at, pickB: curve.at });
      }
      return;
    }
    // Empty space: the chosen corners are made; with nothing chosen the curve picked first is let go.
    if (this.corners.length > 0) await this.commit();
    else this.first = null;
  }

  override async commitTyped(): Promise<void> {
    if (this.corners.length === 0 || !this.typed?.hasValues) return;
    await this.commit();
  }

  /** Enter while no field is open. */
  async finish(): Promise<void> {
    if (this.corners.length > 0) await this.commit();
  }

  /** Makes the corners. A refusal is shown by ctx.run and leaves the tool as it is, so a value can be changed and tried again. */
  private async commit(): Promise<void> {
    if (this.corners.length === 0 || this.working || this.ctx.editor.grouping) return;
    if (this.textWrong()) return;
    const found = this.outcomes().find((o) => o.error)?.error;
    this.working = true;
    try {
      const outcome = found ? await this.ctx.run(this.action, () => Promise.resolve(refusedOutcome(found.invalid))) : await this.ctx.run(this.action, () => this.modify(this.corners));
      if (outcome.ok) {
        this.reset();
        this.ctx.done();
        // After done(), which goes back to selecting and clears a notice: what the corners took away (their lengths, a tangency at a joint).
        notifyOutcome(this.ctx, outcome);
      }
    } finally {
      this.working = false;
    }
  }
}

