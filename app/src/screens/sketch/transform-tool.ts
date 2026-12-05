// The base of the tools that change what is selected by a motion about a base point: move (with the switch "copy") and scale. They work like the tools
// that copy (relation-tool.ts):
//   - what was selected when the tool started is the set, and the tool goes on at once with the base point;
//   - with nothing selected, a click on a point, a curve or a pattern's element adds it to the set (a second click takes it out again) and a click
//     on empty space ends the choosing.
// Then a click sets the base point, and the rubber band shows the selection after the motion while the values follow the pointer or are typed.
// A click or Enter makes the change as one undo step; Esc and the right mouse button (Tool.reset) take back what was not confirmed, and the tool stays.
//
// Nothing here is a frame with handles around the selection: the values stand on the geometry (the length, the direction, the turn, the factor).
// The tool asks the model whether the rest of the sketch lets the selection go there before it asks the editor, and shows what holds it back as the
// list of constraints and dimensions in the dialog of a refused edit (moveBound, the model's own words); nothing is switched off.
import { isProjectedId, type SketchData } from "../../document/types.ts";
import type { EditOutcome, SketchView } from "../../model/index.ts";
import { heldBack } from "../../model/sketch-modify/move.ts";
import { scaleFormulaRefusal } from "../../model/sketch-modify/scale.ts";
import { invalidParts } from "../../model/sketch-shape.ts";
import { checkMotion, chooseElements, moveBy, type Motion } from "../../model/sketch-transform.ts";
import { curveOf } from "../../model/sketch-relations.ts";
import type { SketchHit, SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import { anchorOf, type Anchor } from "./snap.ts";
import { BaseTool, modifyThrough, type CursorSpot, type EditAction, type Pointer } from "./tool.ts";

/** The kinds of hit that are a point or a curve (also projected ones: the model says why they cannot be changed). */
const CHOOSABLE: ReadonlySet<string> = new Set(["point", "line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic", "text"]);

export const idOfHit = (hit: SketchHit | null): string | null => (hit && "id" in hit && CHOOSABLE.has(hit.kind) ? hit.id : null);

/** The sketch as the model reads it: the view's lists with the constraints and the dimensions in one list. */
export function sketchOfView(view: SketchView): SketchData {
  return { ...view, constraints: [...view.constraints, ...view.dimensions] };
}

/** True for an id the tool can take into its set: a point, a curve, a pattern of the sketch or projected geometry. */
function choosable(view: SketchView, id: string): boolean {
  return view.points.some((p) => p.id === id) || curveOf(view, id) !== null || view.patterns.some((p) => p.id === id) || isProjectedId(id);
}

/** The most the rubber band draws of a selection. */
const MAX_PREVIEW_ELEMENTS = 400;

/**
 * What the rubber band shows of the selection after a motion: lines, circles (radius times `radiusFactor`), arcs, ellipses and points. Splines, conics,
 * elliptical arcs and text are not drawn in it (only their points would be wrong); they appear when the change is made.
 */
export function previewMotion(view: SketchView, ids: readonly string[], map: (p: P) => P, radiusFactor: number): SketchPreview {
  const out: Required<Pick<SketchPreview, "lines" | "circles" | "arcs" | "ellipses" | "points">> = { lines: [], circles: [], arcs: [], ellipses: [], points: [] };
  const at = new Map(view.points.map((p) => [p.id, [p.x, p.y] as P] as const));
  const where = (id: string): P => at.get(id) ?? [0, 0];
  const pair = (p: P): [number, number] => [p[0], p[1]];
  for (const id of ids.slice(0, MAX_PREVIEW_ELEMENTS)) {
    const curve = curveOf(view, id);
    if (!curve) {
      if (at.has(id)) out.points.push(pair(map(where(id))));
      continue;
    }
    if (curve.list === "lines") {
      const l = view.lines.find((x) => x.id === id)!;
      out.lines.push({ a: pair(map(where(l.p1))), b: pair(map(where(l.p2))), construction: l.construction });
    } else if (curve.list === "circles") {
      const c = view.circles.find((x) => x.id === id)!;
      out.circles.push({ c: pair(map(where(c.center))), r: c.radius * radiusFactor, construction: c.construction });
    } else if (curve.list === "arcs") {
      const a = view.arcs.find((x) => x.id === id)!;
      const c = map(where(a.center));
      const s = map(where(a.start));
      const e = map(where(a.end));
      out.arcs.push({ c: pair(c), r: Math.hypot(s[0] - c[0], s[1] - c[1]), start: Math.atan2(s[1] - c[1], s[0] - c[0]), end: Math.atan2(e[1] - c[1], e[0] - c[0]), construction: a.construction });
    } else if (curve.list === "ellipses") {
      const el = view.ellipses.find((x) => x.id === id)!;
      const c = map(where(el.center));
      const major = map(where(el.majorEnd));
      const minor = map(where(el.minorEnd));
      out.ellipses.push({ c: pair(c), a: Math.hypot(major[0] - c[0], major[1] - c[1]), b: Math.hypot(minor[0] - c[0], minor[1] - c[1]), angle: Math.atan2(major[1] - c[1], major[0] - c[0]), construction: el.construction });
    }
  }
  return out;
}

export abstract class TransformTool extends BaseTool {
  /** What is changed, in the order it was chosen. */
  protected sources: string[];
  /** The set is final; the tool asks for the base point and then the values. */
  protected chosen: boolean;
  protected base: Anchor | null = null;
  protected cursor: Pointer | null = null;
  protected working = false;

  /** The tool's id as the action of a refused edit (the dialog's title and lead are texts of that id). */
  protected abstract readonly action: EditAction;

  constructor(ctx: ConstructorParameters<typeof BaseTool>[0]) {
    super(ctx);
    // The session builds the tool before it clears the selection, so the selection of the moment the tool starts is still there.
    const view = ctx.view();
    this.sources = [...new Set(ctx.selection().filter((id) => choosable(view, id)))];
    this.chosen = this.sources.length > 0;
  }

  /**
   * An open step that Esc and the right button take back: a set still being picked by clicks, or a base point (and the values after it). A set that
   * is final (taken from the selection, or closed by a click on empty space) is no open step: it is what the tool was given, and cancelStep keeps it.
   */
  inProgress(): boolean {
    return this.chosen ? this.base !== null : this.sources.length > 0;
  }

  /**
   * Esc and the right mouse button: take back what is not confirmed yet and keep the set, so the user can pick a new base point. The tool stays
   * and the selection is never cleared by this; only a further Esc, with nothing open, leaves the tool.
   */
  cancelStep(): void {
    if (!this.chosen) {
      this.reset();
      return;
    }
    this.base = null;
    this.typed?.close();
    this.resetValues();
  }

  /** Back to the very start: the set, the base point and the values are forgotten (undo, redo and the end of the tool). */
  reset(): void {
    this.sources = [];
    this.chosen = false;
    this.base = null;
    this.typed?.close();
    this.resetValues();
  }

  /** The values the tool kept besides the set and the base point. */
  protected resetValues(): void {}

  override highlight(): string[] {
    return [...this.sources];
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  /** The tools change what is there and draw nothing: the normal pointer stays. */
  override cursorAt(): CursorSpot | null {
    return null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    if (!this.chosen) {
      const id = idOfHit(pointer.hit);
      if (id !== null) this.sources = this.sources.includes(id) ? this.sources.filter((s) => s !== id) : [...this.sources, id];
      else if (pointer.hit === null && this.sources.length > 0) this.chosen = true;
      return;
    }
    if (!this.base) {
      this.base = anchorOf(pointer, this.ctx.view());
      return;
    }
    await this.make();
  }

  override async commitTyped(): Promise<void> {
    if (this.chosen && this.base && this.typed?.hasValues) await this.make();
  }

  /** Enter with no field open: makes the change with the values as they stand. */
  async finish(): Promise<void> {
    if (this.chosen && this.base) await this.make();
  }

  /** Where the pointer is in the sketch (snapped like a click), or null before the first move. */
  protected pointerAt(): P | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()).at : null;
  }

  /** The motion the values stand for now, or null while they do not make one (a field holds wrong text). */
  protected abstract motion(): Motion | null;

  /** The radius factor of circles in the rubber band. */
  protected radiusFactor(): number {
    return 1;
  }

  override preview(): SketchPreview | null {
    if (!this.chosen) return null;
    if (!this.base) {
      const at = this.pointerAt();
      return at ? { points: [[at[0], at[1]]] } : null;
    }
    const base: [number, number] = [this.base.at[0], this.base.at[1]];
    const motion = this.motion();
    if (!motion) return { points: [base] };
    const shown = previewMotion(this.ctx.view(), this.sources, (p) => moveBy(motion, p), this.radiusFactor());
    return { ...shown, points: [...(shown.points ?? []), base] };
  }

  /** What the editor is asked: the modification and its input, or null while the values make none. */
  protected abstract request(): { id: "move" | "copy" | "scale"; input: unknown } | null;

  /**
   * What holds the selection back at the motion now, as the refusal the model itself gives for it (moveBound with the names of ALL constraints and
   * dimensions that hold), or null when nothing holds it. The tool asks first, so a held motion never reaches the editor, and a click and Enter
   * get the same dialog text as a command or script gets. Only a motion that is not a copy can be held.
   */
  private held(motion: Motion, id: "move" | "scale"): EditOutcome | null {
    const view = this.ctx.view();
    try {
      const sketch = sketchOfView(view);
      const chosen = chooseElements(sketch, this.sources, id);
      const verdicts = checkMotion(sketch, chosen, motion);
      // The same order as the scale module: a formula that would not follow the scaling is named before what holds the selection.
      const refusal = (id === "scale" ? scaleFormulaRefusal(sketch, chosen, verdicts) : null) ?? (verdicts.bound.length > 0 ? heldBack(verdicts.bound) : null);
      if (!refusal) return null;
      return { ok: false, reason: "invalid", message: refusal.message, ...invalidParts(refusal) };
    } catch {
      // What the model refuses with a code (projected geometry, a copy of a pattern, formulas) is worded by the editor's own refusal.
      return null;
    }
  }

  protected async make(): Promise<void> {
    if (this.ctx.editor.grouping || this.working) return;
    const request = this.request();
    const motion = this.motion();
    if (!request || !motion) return;
    this.working = true;
    try {
      const refused = request.id === "copy" ? null : this.held(motion, request.id);
      const outcome = await this.ctx.run(this.action, () => (refused ? Promise.resolve(refused) : modifyThrough(this.ctx, request.id as never, request.input as never)));
      // A refusal leaves the tool as it is, so the values can be changed and tried again; a change that was made ends the tool.
      if (outcome.ok) {
        this.typed?.close();
        this.reset();
        this.ctx.done();
      }
    } finally {
      this.working = false;
    }
  }
}
