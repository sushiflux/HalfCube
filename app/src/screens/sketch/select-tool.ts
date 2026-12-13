// The default tool: a click selects, a click on nothing clears, Shift adds or removes, and pressing on a point or a curve and
// moving drags it (a line moves both its end points, a circle its centre, any other curve the points it is made of). The sketch follows the drag through
// the editor's drag session; lifting the button commits one undo step and Esc puts everything back.
// Pressing on a dimension (its number or its line) and moving drags the dimension instead: the number and with it the dimension line go where the
// pointer goes, length dimensions snap to the rows and numbers of their parallel neighbours (dimension-snap.ts) unless Ctrl is held, and a dashed guide
// shows what they rest on. Only the place of the number changes: the value stays, nothing is solved; lifting the button commits ONE undo step
// (the editor's moveLabel), Esc and the right mouse button put the number back.
import { geometryOf } from "../../document/dimension-label.ts";
import { curvePoints } from "../../document/sketch-elements.ts";
import { isProjectedId } from "../../document/types.ts";
import type { SketchDimensionView, SketchDrag, SketchView } from "../../model/index.ts";
import { displayedLabel } from "../../viewport/sketch/label-clearance.ts";
import { directionOf, linearDimensions, snapLabel, type LabelSnap, type LinearDimension } from "./dimension-snap.ts";
import { pointAt } from "./measure.ts";
import type { P } from "./geometry.ts";
import { BaseTool, type PromptId, type Pointer } from "./tool.ts";
import type { SketchHit, SketchPreview } from "../../viewport/sketch/types.ts";

/** The pointer must move this far (CSS px) before a press becomes a drag. */
export const DRAG_START_PX = 4;

/** The id a hit selects, or null (a projected arc, ellipse, elliptical arc or spline is no reference of anything, so it is not selected; an arc of the sketch itself is). */
export function selectableId(hit: SketchHit | null): string | null {
  if (!hit) return null;
  if (hit.kind === "arc" || hit.kind === "ellipse" || hit.kind === "ellipseArc" || hit.kind === "spline") return isProjectedId(hit.id) ? null : hit.id;
  if (hit.kind === "point" || hit.kind === "line" || hit.kind === "circle" || hit.kind === "conic" || hit.kind === "text" || hit.kind === "dimension") return hit.id;
  return null;
}

/** The points a curve of the sketch is made of, which move together when it is dragged (a fit point spline: its fit points, the poles follow). */
function pointsOfCurve(hit: Extract<SketchHit, { kind: "arc" | "ellipse" | "ellipseArc" | "spline" | "conic" | "text" }>, view: SketchView): string[] {
  const unique = (ids: readonly string[]): string[] => [...new Set(ids)];
  switch (hit.kind) {
    case "arc": {
      const a = view.arcs.find((q) => q.id === hit.id);
      return a ? unique(curvePoints.arcs(a)) : [];
    }
    case "ellipse": {
      const e = view.ellipses.find((q) => q.id === hit.id);
      return e ? unique(curvePoints.ellipses(e)) : [];
    }
    case "ellipseArc": {
      const e = view.ellipseArcs.find((q) => q.id === hit.id);
      return e ? unique(curvePoints.ellipseArcs(e)) : [];
    }
    case "spline": {
      const n = view.splines.find((q) => q.id === hit.id);
      return n ? unique(n.fit ? n.fit.map((f) => f.point) : n.poles) : [];
    }
    case "conic": {
      const o = view.conics.find((q) => q.id === hit.id);
      return o ? unique(curvePoints.conics(o)) : [];
    }
    case "text": {
      const t = view.texts.find((q) => q.id === hit.id);
      return t ? unique(curvePoints.texts(t)) : [];
    }
  }
}

/** The points a press on this hit would drag (none for projected geometry: it is fixed). */
export function dragTargets(hit: SketchHit | null, view: SketchView): string[] {
  if (!hit) return [];
  if (hit.kind === "point") return isProjectedId(hit.id) ? [] : [hit.id];
  if (hit.kind === "line") {
    const l = view.lines.find((q) => q.id === hit.id);
    return l ? [l.p1, l.p2] : [];
  }
  if (hit.kind === "circle") {
    const c = view.circles.find((q) => q.id === hit.id);
    return c ? [c.center] : [];
  }
  // Every other curve of the sketch itself (a projected arc is fixed) moves with all the points it is made of.
  if (hit.kind === "arc" || hit.kind === "ellipse" || hit.kind === "ellipseArc" || hit.kind === "spline" || hit.kind === "conic" || hit.kind === "text") return isProjectedId(hit.id) ? [] : pointsOfCurve(hit, view);
  return [];
}

interface Press {
  x: number;
  y: number;
  /** Where the pointer was when pressed (sketch coordinates). */
  grab: P;
  targets: string[];
  /** Where the first dragged point was then. */
  base: P | null;
}

/** A press on a dimension: the number is dragged once the pointer has moved DRAG_START_PX. */
interface LabelPress {
  id: string;
  x: number;
  y: number;
  /** Where the pointer was when pressed, and where the number was then (sketch coordinates). */
  grab: P;
  base: P;
}

/** A dimension that is being dragged. */
interface LabelDrag {
  id: string;
  /** Where the number is now (what the view shows). */
  at: P;
  grab: P;
  base: P;
  /** The direction its dimension line runs in, null for a kind that does not snap. */
  direction: P | null;
  neighbours: LinearDimension[];
  /** The dimension itself (kind and references: where its number may be drawn). */
  subject: SketchDimensionView;
  snap: LabelSnap | null;
}

export class SelectTool extends BaseTool {
  readonly id = "select" as const;
  private press: Press | null = null;
  private drag: SketchDrag | null = null;
  private labelPress: LabelPress | null = null;
  private label: LabelDrag | null = null;
  private working = false;

  inProgress(): boolean {
    return this.drag !== null || this.label !== null;
  }

  prompt(): PromptId {
    return this.label ? "dragLabel" : "select";
  }

  /** The dashed guides of what the dragged number rests on (the layer draws them in a look of their own). */
  override preview(): SketchPreview | null {
    const guides = this.label?.snap?.guides;
    return guides && guides.length > 0 ? { dimensionGuides: guides.map((g) => ({ a: [g.a[0], g.a[1]], b: [g.b[0], g.b[1]] })) } : null;
  }

  reset(): void {
    this.drag?.cancel();
    this.drag = null;
    this.press = null;
    this.labelPress = null;
    if (this.label) this.ctx.editor.cancelPreview();
    this.label = null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    const view = this.ctx.view();
    const id = selectableId(pointer.hit);
    const current = this.ctx.selection();
    if (pointer.shift) {
      if (id) this.ctx.setSelection(current.includes(id) ? current.filter((x) => x !== id) : [...current, id]);
      return;
    }
    this.ctx.setSelection(id ? [id] : []);
    const hit = pointer.hit;
    if (hit?.kind === "dimension") {
      const dimension = view.dimensions.find((d) => d.id === hit.id);
      // The drag starts from where the number is DRAWN (kept clear of its geometry by a pixel minimum), so it does not jump when the stored place is nearer.
      if (dimension) this.labelPress = { id: dimension.id, x: pointer.x, y: pointer.y, grab: pointer.at, base: displayedLabel(dimension, geometryOf(view), 1 / this.ctx.pxPerMm()) };
      return;
    }
    const targets = dragTargets(pointer.hit, view);
    if (targets.length === 0) return;
    this.press = { x: pointer.x, y: pointer.y, grab: pointer.at, targets, base: pointAt(view, targets[0]!) };
  }

  /** The number follows the pointer (keeping where it was grabbed), snapped to the neighbours unless Ctrl is held. */
  private dragLabel(press: LabelPress, pointer: Pointer): void {
    if (!this.label) {
      if (Math.hypot(pointer.x - press.x, pointer.y - press.y) < DRAG_START_PX) return;
      const view = this.ctx.view();
      const dimension = view.dimensions.find((d) => d.id === press.id);
      if (!dimension) return;
      const g = geometryOf(view);
      const mmPerPx = 1 / this.ctx.pxPerMm();
      this.label = {
        id: press.id,
        at: press.base,
        grab: press.grab,
        base: press.base,
        direction: directionOf(dimension, g),
        neighbours: linearDimensions(view.dimensions.filter((d) => d.id !== press.id), g, mmPerPx),
        subject: dimension,
        snap: null,
      };
    }
    const drag = this.label;
    const target: P = [drag.base[0] + (pointer.at[0] - drag.grab[0]), drag.base[1] + (pointer.at[1] - drag.grab[1])];
    // What is stored is what is drawn: a place inside the clearance of the dimension's own geometry is carried out of it (displayedLabel), and a row
    // the number would rest on inside that clearance is no row (the guide would show a place the number does not stand on).
    const g = geometryOf(this.ctx.view());
    const shown = (at: P): P => displayedLabel({ ...drag.subject, label: { x: at[0], y: at[1] } }, g, 1 / this.ctx.pxPerMm());
    const clear = shown(target);
    let snap = drag.direction && pointer.ctrl !== true ? snapLabel(drag.direction, drag.neighbours, clear, this.ctx.pxPerMm()) : null;
    if (snap) {
      const placed = shown(snap.at);
      if (Math.hypot(placed[0] - snap.at[0], placed[1] - snap.at[1]) > 1e-9) snap = null;
    }
    drag.snap = snap;
    drag.at = snap ? snap.at : clear;
    this.ctx.editor.previewLabel(drag.id, { x: drag.at[0], y: drag.at[1] });
  }

  override hover(pointer: Pointer): void {
    if (this.labelPress) {
      this.dragLabel(this.labelPress, pointer);
      return;
    }
    const press = this.press;
    if (!press || !press.base) return;
    if (!this.drag) {
      if (Math.hypot(pointer.x - press.x, pointer.y - press.y) < DRAG_START_PX) return;
      this.drag = this.ctx.editor.beginDrag(press.targets);
    }
    this.drag.moveTo(press.base[0] + (pointer.at[0] - press.grab[0]), press.base[1] + (pointer.at[1] - press.grab[1]));
  }

  override async up(_pointer: Pointer): Promise<void> {
    const label = this.label;
    this.labelPress = null;
    this.label = null;
    if (label) {
      // One undo step for the whole drag; a number brought back to where it was changes nothing.
      if (Math.hypot(label.at[0] - label.base[0], label.at[1] - label.base[1]) < 1e-9) {
        this.ctx.editor.cancelPreview();
        return;
      }
      this.working = true;
      try {
        const outcome = await this.ctx.run({ kind: "drag" }, () => this.ctx.editor.moveLabel(label.id, { x: label.at[0], y: label.at[1] }));
        // A refused edit leaves the sketch as it was: the number goes back to where it stood.
        if (!outcome.ok) this.ctx.editor.cancelPreview();
      } finally {
        this.working = false;
      }
      return;
    }
    const drag = this.drag;
    this.press = null;
    this.drag = null;
    if (!drag) return;
    this.working = true;
    try {
      await this.ctx.run({ kind: "drag" }, () => drag.end());
    } finally {
      this.working = false;
    }
  }
}
