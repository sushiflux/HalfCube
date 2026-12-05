// The base of the tools that copy what is chosen: mirror, rectangular pattern, circular pattern (draw/mirror.ts, patternRect.ts,
// patternCirc.ts). They work on a set of sources:
//   - what was selected when the tool started is the set, and the tool goes on at once with its next step;
//   - with nothing selected, a click on a point or curve adds it to the set (a second click takes it out again) and a click on empty
//     space ends the choosing and goes on with the next step.
// The sources are shown as selected while the tool runs. The tool never changes the sketch itself; it hands the sources and the values to
// the editor (the shapes of model/sketch-shapes/mirror.ts and pattern.ts).
import type { CountRule } from "../../document/index.ts";
import { isProjectedId } from "../../document/types.ts";
import type { SketchView } from "../../model/index.ts";
import { applyTransform, copyableSources, curveOf, sourcePoints, type Transform } from "../../model/sketch-relations.ts";
import { MAX_PATTERN_INSTANCES } from "../../model/sketch-shapes/pattern.ts";
import { ellipseParameter } from "../../viewport/sketch/curves.ts";
import type { SketchHit, SketchPreview } from "../../viewport/sketch/types.ts";
import type { P } from "./geometry.ts";
import { anchorOf } from "./snap.ts";
import { BaseTool, type CursorSpot, type Pointer, type ToolContext } from "./tool.ts";

/** The id of the point or curve a hit stands for, or null for everything that cannot be copied (dimensions, regions, axes, projected geometry). */
export function sourceOfHit(hit: SketchHit | null): string | null {
  if (!hit || !("id" in hit) || !COPYABLE_HITS.has(hit.kind) || isProjectedId(hit.id)) return null;
  return hit.id;
}

/** The kinds of hit that are a point or a curve of the sketch. */
const COPYABLE_HITS: ReadonlySet<string> = new Set(["point", "line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic", "text"]);

/** The count a pattern starts with: the sources and one copy. */
export const DEFAULT_COUNT = 2;

/**
 * The count of a circular pattern: the places around, the sources included, from 2 (one place is no pattern) to the most a pattern may have
 * (the shape refuses more). The rectangular pattern has two counts, each from 1; together they must give 2 to the same most (see PlaceFields).
 */
export const CIRCULAR_COUNT_RULE: CountRule = { min: 2, max: MAX_PATTERN_INSTANCES, word: "places" };
export const RECTANGULAR_COUNT_RULE: CountRule = { min: 1, max: MAX_PATTERN_INSTANCES, word: "places" };

export abstract class RelationTool extends BaseTool {
  /** What is copied, in the order it was chosen; points that are ends of a chosen curve are not listed (the curve brings them). */
  protected sources: string[];
  /** The sources are final; the tool asks for the rest (the mirror line, the centre, the values). */
  protected chosen: boolean;
  protected cursor: Pointer | null = null;
  protected working = false;

  constructor(ctx: ToolContext) {
    super(ctx);
    // The session builds the tool before it clears the selection, so the selection of the moment the tool starts is still there.
    this.sources = copyableSources(ctx.view(), ctx.selection());
    this.chosen = this.sources.length > 0;
  }

  /** The tool is working on something: a set (also a final one) is there. The session needs this for the live fields, typing and Enter. */
  inProgress(): boolean {
    return this.sources.length > 0;
  }

  /**
   * An open step that Esc and the right button take back: a set still being picked by clicks, or (once the set is final) whatever the subclass
   * reports as open after it. A set that is final (taken from the selection, or closed by a click on empty space) is no open step by itself.
   */
  hasOpenStep(): boolean {
    return this.chosen ? this.stepOpen() : this.sources.length > 0;
  }

  /** What is open after the final set: the circular pattern's centre. The mirror line and the rectangular pattern's values have none. */
  protected stepOpen(): boolean {
    return false;
  }

  /** Forgets what comes after the set (the centre, the kept readings of the fields); the set stays. */
  protected dropStep(): void {}

  /**
   * Esc and the right mouse button: a set still being picked is taken back; a final set stays and only what comes after it goes. The tool stays
   * and the selection is never cleared here; only a further Esc, with nothing open, leaves the tool (session.escape).
   */
  cancelStep(): void {
    if (!this.chosen) {
      this.reset();
      return;
    }
    this.typed?.close();
    this.dropStep();
  }

  reset(): void {
    this.sources = [];
    this.chosen = false;
    this.typed?.close();
  }

  override highlight(): string[] {
    return [...this.sources];
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
    const anchor = anchorOf(this.cursor, this.ctx.view());
    return { at: anchor.at, snapped: anchor.kind !== "free" };
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    if (!this.chosen) {
      const id = sourceOfHit(pointer.hit);
      if (id !== null) {
        this.sources = this.sources.includes(id) ? this.sources.filter((s) => s !== id) : copyableSources(this.ctx.view(), [...this.sources, id]);
      } else if (pointer.hit === null && this.sources.length > 0) {
        this.chosen = true;
      }
      return;
    }
    await this.pick(pointer);
  }

  /** A click after the sources are chosen. */
  protected abstract pick(pointer: Pointer): Promise<void>;

  /**
   * Runs the edit unless a command holds an undo group open (the click is then ignored and the tool stays as it is, so the user can
   * confirm again a moment later), and goes back to selecting afterwards. Works whatever the outcome: the editor says why it refused.
   */
  protected async applyAndLeave(run: () => Promise<unknown>): Promise<void> {
    if (this.ctx.editor.grouping || this.working) return;
    this.working = true;
    try {
      await run();
    } finally {
      this.working = false;
    }
    this.typed?.close();
    this.reset();
    this.ctx.done();
  }

  /** Where the pointer is in the sketch (snapped like a click), or null before the first move. */
  protected pointerAt(): P | null {
    return this.cursor ? anchorOf(this.cursor, this.ctx.view()).at : null;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Looking at the sources

/** The middle of the box around the points of the sources: where the values of a pattern are shown and a direction is measured from. */
export function centreOfSources(view: SketchView, sources: readonly string[]): P {
  const ids = sourcePoints(view, sources);
  const at = view.points.filter((p) => ids.has(p.id));
  if (at.length === 0) return [0, 0];
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
}

const MAX_PREVIEW_COPIES = 200;

/**
 * What the rubber band shows of the copies: lines, circles, arcs, ellipses, elliptical arcs and points, laid by each transform. Splines, conics and text
 * are not drawn in it (only their points would be wrong); they appear when the copies are made. mirror: arcs run the other way round.
 */
export function previewCopies(view: SketchView, sources: readonly string[], transforms: readonly Transform[], mirror: boolean): SketchPreview {
  const out: Required<Pick<SketchPreview, "lines" | "circles" | "arcs" | "ellipses" | "ellipseArcs" | "points">> = { lines: [], circles: [], arcs: [], ellipses: [], ellipseArcs: [], points: [] };
  const where = (id: string): P => {
    const p = view.points.find((q) => q.id === id);
    return p ? [p.x, p.y] : [0, 0];
  };
  const pair = (p: P): [number, number] => [p[0], p[1]];
  for (const t of transforms.slice(0, MAX_PREVIEW_COPIES)) {
    const at = (id: string): P => applyTransform(t, where(id));
    for (const id of sources) {
      const curve = curveOf(view, id);
      if (!curve) {
        out.points.push(pair(at(id)));
        continue;
      }
      if (curve.list === "lines") {
        const l = view.lines.find((x) => x.id === id)!;
        out.lines.push({ a: pair(at(l.p1)), b: pair(at(l.p2)), construction: l.construction });
      } else if (curve.list === "circles") {
        const c = view.circles.find((x) => x.id === id)!;
        out.circles.push({ c: pair(at(c.center)), r: c.radius, construction: c.construction });
      } else if (curve.list === "arcs") {
        const a = view.arcs.find((x) => x.id === id)!;
        const c = at(a.center);
        const s = at(mirror ? a.end : a.start);
        const e = at(mirror ? a.start : a.end);
        out.arcs.push({ c: pair(c), r: Math.hypot(s[0] - c[0], s[1] - c[1]), start: Math.atan2(s[1] - c[1], s[0] - c[0]), end: Math.atan2(e[1] - c[1], e[0] - c[0]), construction: a.construction });
      } else if (curve.list === "ellipses") {
        const el = view.ellipses.find((x) => x.id === id)!;
        const c = at(el.center);
        const major = at(el.majorEnd);
        const a = Math.hypot(major[0] - c[0], major[1] - c[1]);
        const m0 = where(el.minorEnd);
        const c0 = where(el.center);
        out.ellipses.push({ c: pair(c), a, b: Math.hypot(m0[0] - c0[0], m0[1] - c0[1]), angle: Math.atan2(major[1] - c[1], major[0] - c[0]), construction: el.construction });
      } else if (curve.list === "ellipseArcs") {
        const el = view.ellipseArcs.find((x) => x.id === id);
        if (!el) continue;
        const c = at(el.center);
        const major = at(el.majorEnd);
        const a = Math.hypot(major[0] - c[0], major[1] - c[1]);
        const m0 = where(el.minorEnd);
        const c0 = where(el.center);
        const b = Math.hypot(m0[0] - c0[0], m0[1] - c0[1]);
        const angle = Math.atan2(major[1] - c[1], major[0] - c[0]);
        // The parameters of the ends on the copy's own ellipse; a mirror image runs the other way round, so it starts at the image of the end.
        const from = ellipseParameter(c, a, b, angle, at(mirror ? el.end : el.start));
        const to = ellipseParameter(c, a, b, angle, at(mirror ? el.start : el.end));
        out.ellipseArcs.push({ c: pair(c), a, b, angle, start: from, end: to, construction: el.construction });
      }
    }
  }
  return out;
}
