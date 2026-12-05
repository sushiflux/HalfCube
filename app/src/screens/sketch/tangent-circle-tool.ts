// The base of the two tangent circle tools. The first clicks pick curves (lines, circles and arcs of the sketch, never a point or empty
// space); the circle that touches them and whose touch points lie nearest to the picked places is shown while the pointer moves
// (model/tangent-circles.ts works it out in closed form) and made with the last click. The two curve tool takes the radius from the pointer
// or the keyboard as its third step; the three curve tool needs nothing more. Beside the tools, not in draw/ (every file there is a tool module).
import { tangentCircles, tangentTargetOf, nearestTangentCircle, type TangentCircle, type TangentTarget } from "../../model/tangent-circles.ts";
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import { MultiPointTool } from "./multi-point-tool.ts";
import type { Pointer } from "./tool.ts";

/** A curve the user picked, and the place on it that was clicked. */
export interface CurvePick {
  id: string;
  at: P;
}

/** The circle shown for the picks so far, with what it was made from. */
export interface TangentCandidate {
  circle: TangentCircle;
  picks: CurvePick[];
}

export abstract class TangentCircleTool extends MultiPointTool {
  protected readonly clicks: number = 3;
  /** How many curves are picked first (the clicks after them are not curves). */
  protected abstract readonly curves: 2 | 3;
  /** The curve of each click, by the click's number: only the first `curves` entries are used. */
  protected picks: CurvePick[] = [];

  override reset(): void {
    super.reset();
    this.picks = [];
  }

  /** The line, circle or arc of the sketch the pointer is on (or at the snap point of), or null. */
  protected curveAt(pointer: Pointer | null): CurvePick | null {
    if (!pointer) return null;
    let found: CurvePick | null = null;
    const fraction = pointer.fraction;
    if (fraction?.active && (fraction.kind === "line" || fraction.kind === "circle" || fraction.kind === "arc")) found = { id: fraction.curve, at: [fraction.active.u, fraction.active.v] };
    else if (pointer.hit && (pointer.hit.kind === "line" || pointer.hit.kind === "circle" || pointer.hit.kind === "arc")) found = { id: pointer.hit.id, at: [pointer.hit.u, pointer.hit.v] };
    // A projected edge of a face is no curve this circle can be tied to; only the sketch's own curves resolve to a target.
    return found && tangentTargetOf(this.ctx.view(), found.id) ? found : null;
  }

  /** The curves picked so far, plus the one under the pointer when the next click would pick it. */
  protected pickedWithHover(): CurvePick[] {
    const set = this.picks.slice(0, Math.min(this.anchors.length, this.curves));
    if (set.length >= this.curves) return set;
    const hover = this.curveAt(this.cursor);
    return hover && !set.some((p) => p.id === hover.id) ? [...set, hover] : set;
  }

  /** The targets of the picks; a pick that is no longer there (the sketch changed) gives none at all. */
  protected targetsOf(picks: readonly CurvePick[]): TangentTarget[] | null {
    const targets = picks.map((p) => tangentTargetOf(this.ctx.view(), p.id));
    return targets.every((t) => t !== null) ? targets : null;
  }

  /** The circle for the picks and, with two curves, a radius: the one whose touch points are nearest to the picked places. */
  protected candidateFor(picks: readonly CurvePick[], radius?: number): TangentCandidate | null {
    if (picks.length !== this.curves) return null;
    const targets = this.targetsOf(picks);
    if (!targets) return null;
    if (radius !== undefined && !(radius > 0)) return null;
    const circle = nearestTangentCircle(tangentCircles(targets, radius), picks.map((p) => p.at));
    return circle ? { circle, picks: [...picks] } : null;
  }

  /** The curves picked so far are shown as selected (the one under the pointer is lit by the view's own hover). */
  override highlight(): string[] {
    return this.picks.slice(0, Math.min(this.anchors.length, this.curves)).map((p) => p.id);
  }

  /** What the preview shows for a candidate: the circle and a tangent mark at each touch point. */
  protected previewOf(candidate: TangentCandidate | null, hints: NonNullable<SketchPreview["hints"]>): SketchPreview | null {
    if (!candidate) return hints.length > 0 ? { hints } : null;
    const { circle } = candidate;
    return {
      circles: [{ c: [circle.center[0], circle.center[1]], r: circle.radius }],
      points: [[circle.center[0], circle.center[1]]],
      hints: [...hints, ...circle.touch.map((t): NonNullable<SketchPreview["hints"]>[number] => ({ kind: "tangent", at: [t[0], t[1]] }))],
    };
  }

  /** A press-drag-release picks nothing: the curves are picked by clicks, and the release must not set a point that is no curve. */
  override up(_pointer: Pointer): Promise<void> {
    return Promise.resolve();
  }

  override async down(pointer: Pointer): Promise<void> {
    const stage = this.anchors.length;
    if (stage < this.curves) {
      const pick = this.curveAt(pointer);
      // Nothing but a line, circle or arc is picked, and each curve once. A click that picks nothing says why in the hint line (it is
      // no failure, so no dialog; the hint line keeps the instruction and comes back with the next click or key).
      if (!pick) {
        this.ctx.notify("noTangentCurve");
        return;
      }
      if (this.picks.slice(0, stage).some((p) => p.id === pick.id)) {
        this.ctx.notify("tangentCurveTaken");
        return;
      }
      this.picks[stage] = pick;
    }
    await super.down(pointer);
  }
}
