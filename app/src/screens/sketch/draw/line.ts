// The line tool: a chain of segments, every click ends one segment and starts the next; Esc ends the chain. The length and the
// angle can be typed while the rubber band follows the pointer.
//
// Pressing on the point the chain stands on (the end of the line or arc just drawn) and dragging away makes an arc instead of a line: it
// leaves the last curve tangent, ends where the pointer is let go, and the chain goes on from there. A click on that point does nothing (a
// zero-length line is none), so the gesture cannot be mistaken for a segment.
//
// The free end of the rubber band is taken onto an ideal direction when it is within 7 screen px of it: horizontal or vertical, else tangent to
// the curve the line starts on, else perpendicular or parallel to the line that ends at the start (the segment drawn before) or to the reference
// line (the line the pointer was over last while the tool is active). One constraint per segment, made right after the line in the same undo
// step; a refusal of that constraint leaves the line standing and says nothing (auto-constraints.ts has the rules).
import { deg, type mm } from "../../../document/index.ts";
import type { EditOutcome, LineOptions } from "../../../model/index.ts";
import { tangentArc, tangentArcShape } from "../../../model/arc-math.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { arcPreview, curveEndingAt, tup } from "../arc-tool-parts.ts";
import { directionCandidates, type AutoKind, type DirectionCandidate } from "../auto-constraints.ts";
import { liveLine } from "../field-layout.ts";
import { angleDeg, distance, dot, length, mid, polar, sub, type P } from "../geometry.ts";
import { anchorOf, anchorOfPoint, directionAngle, inferLineEnd, type Anchor, type Direction } from "../snap.ts";
import type { CursorSpot, DrawToolModule, LiveField, Pointer, PromptId } from "../tool.ts";
import { DRAG_DRAW_PX, EPSILON_MM, TwoPointTool } from "../two-point-tool.ts";
import { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    line: true;
  }
  interface DrawPromptIds {
    lineStart: true;
    lineEnd: true;
  }
}

/** How near (CSS px) a press must be to the chain's point to start a tangent arc. */
const ARC_ARM_PX = 10;

interface LineEnd {
  anchor: Anchor;
  direction: Direction;
  /** The constraint the free end was taken onto besides horizontal and vertical: tangent, perpendicular or parallel to `ref`. */
  auto?: { kind: AutoKind; ref: string };
  length?: ReturnType<typeof mm>;
  angle?: ReturnType<typeof deg>;
}

/** Chain of segments: every click ends one segment and starts the next. Esc ends the chain. */
export class LineTool extends TwoPointTool {
  readonly id = "line" as const;
  override readonly typed = new TypedFields(
    [
      { id: "length", kind: "length", sign: "positive" },
      { id: "angle", kind: "angle", sign: "any" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  /** A press on the chain's point that may become a tangent arc: where it was pressed. */
  private armed: { x: number; y: number } | null = null;

  /** The reference line of perpendicular and parallel: the line the pointer was over last. It outlives a chain (Esc) and goes with the tool. */
  private reference: string | null = null;

  /** Counts the resets, so a segment still being made when the chain is ended (Esc, right-click) cannot bring the chain back. */
  private resets = 0;

  prompt(): PromptId {
    return this.start ? "lineEnd" : "lineStart";
  }

  override reset(): void {
    super.reset();
    this.armed = null;
    this.resets += 1;
  }

  override hover(pointer: Pointer): void {
    this.noteReference(pointer);
    super.hover(pointer);
  }

  private noteReference(pointer: Pointer): void {
    if (pointer.hit?.kind === "line") this.reference = pointer.hit.id;
  }

  /** What the free end of the line could be taken onto from the start (a few lookups in the view, so it is worked out again at every call). */
  private candidates(): readonly DirectionCandidate[] {
    const start = this.start;
    return start ? directionCandidates(this.ctx.view(), start.ref, this.reference) : [];
  }

  // ------------------------------------------------------------------------------------------------ tangent arc

  /** The curve the chain stands on, the one a tangent arc would leave: it ends at the chain's point. */
  private tangentSource() {
    const ref = this.start?.ref;
    return ref !== undefined ? curveEndingAt(this.ctx.view(), ref) : null;
  }

  /** The arc the pointer drags out now, or null while the drag is short or there is none (the pointer is on the tangent line). */
  private dragArc(pointer: Pointer | null) {
    const start = this.start;
    const armed = this.armed;
    const source = this.tangentSource();
    if (!start || !armed || !source || !pointer) return null;
    if (Math.hypot(pointer.x - armed.x, pointer.y - armed.y) < DRAG_DRAW_PX) return null;
    const end = anchorOf(pointer, this.ctx.view());
    const arc = tangentArc(start.at, source.direction, end.at);
    return arc ? { arc, end, source } : null;
  }

  override async down(pointer: Pointer): Promise<void> {
    this.noteReference(pointer);
    const start = this.start;
    if (start && this.tangentSource() && distance(start.at, pointer.at) * this.ctx.pxPerMm() <= ARC_ARM_PX) {
      this.cursor = pointer;
      this.armed = { x: pointer.x, y: pointer.y };
      return;
    }
    await super.down(pointer);
  }

  override async up(pointer: Pointer): Promise<void> {
    if (!this.armed) {
      await super.up(pointer);
      return;
    }
    const made = this.dragArc(pointer);
    this.armed = null;
    if (made && !this.ctx.editor.grouping) await this.commitArc(made);
  }

  private async commitArc({ arc, end, source }: NonNullable<ReturnType<LineTool["dragArc"]>>): Promise<void> {
    const start = this.start;
    if (!start) return;
    const shape = tangentArcShape(start.at, end.at, arc);
    const [first, second] = shape.startsAt === "first" ? [start.input, end.input] : [end.input, start.input];
    const resets = this.resets;
    const outcome = await this.ctx.run({ kind: "arcTangent" }, () =>
      this.ctx.editor.addShape("arc", { center: { x: arc.center[0], y: arc.center[1] }, start: first, end: second, tangentTo: source.id }),
    );
    // The chain was ended while the engine was at work: the segment stays, nothing goes on from it.
    if (this.resets !== resets) return;
    this.typed.close();
    if (!outcome.ok) {
      this.reset();
      return;
    }
    // Like a line, an arc that ends on an existing point or the origin finishes the chain; otherwise the next segment starts at its end.
    const made = this.ctx.view().arcs[this.ctx.view().arcs.length - 1];
    const endId = made ? (shape.startsAt === "first" ? made.end : made.start) : null;
    const ended = end.kind === "point" || end.kind === "origin";
    const next = !ended && endId ? anchorOfPoint(this.ctx.view(), endId) : null;
    if (next) this.start = next;
    else this.reset();
  }

  private end(): LineEnd | null {
    const start = this.start;
    const cursor = this.cursor;
    if (!start || !cursor) return null;
    const s = start.at;
    const length_ = this.typed.value("length");
    const angle = this.typed.value("angle");
    const under = anchorOf(cursor, this.ctx.view());
    if (length_ || angle) {
      const toCursor = sub(under.at, s);
      const dir = angle ? angle.value : length(toCursor) > 0 ? angleDeg(toCursor) : 0;
      const len = length_
        ? length_.value
        : dot(toCursor, polar([0, 0], 1, dir));
      if (!(len > EPSILON_MM)) return null;
      const at = polar(s, len, dir);
      return { anchor: { kind: "free", input: { x: at[0], y: at[1] }, at }, direction: null, ...(length_ ? { length: length_ } : {}), ...(angle ? { angle } : {}) };
    }
    if (under.kind === "free") {
      const inferred = inferLineEnd(s, under.at, this.ctx.pxPerMm(), this.candidates());
      if (inferred) {
        const anchor: Anchor = { kind: "free", input: { x: inferred.end[0], y: inferred.end[1] }, at: inferred.end };
        if (inferred.kind === "horizontal" || inferred.kind === "vertical") return { anchor, direction: inferred.kind };
        if (inferred.ref !== undefined) return { anchor, direction: null, auto: { kind: inferred.kind, ref: inferred.ref } };
      }
    }
    return { anchor: under, direction: null };
  }

  /** A free end near an ideal direction (horizontal, vertical, tangent, perpendicular, parallel) is taken onto it (as the line itself is), so the square sits there too. */
  override cursorAt(): CursorSpot | null {
    const spot = super.cursorAt();
    if (!spot || spot.snapped || !this.start || this.typed.value("length") || this.typed.value("angle")) return spot;
    const inferred = inferLineEnd(this.start.at, spot.at, this.ctx.pxPerMm(), this.candidates());
    return inferred ? { at: inferred.end, snapped: true } : spot;
  }

  override preview(): SketchPreview | null {
    const start = this.start;
    if (!start) return null;
    if (this.armed) {
      // While the chain's point is pressed the rubber band is the tangent arc (or nothing yet, for a short drag).
      const made = this.dragArc(this.cursor);
      if (!made) return { points: [tup(start.at)], hints: [] };
      const shape = tangentArcShape(start.at, made.end.at, made.arc);
      const [from, to] = shape.startsAt === "first" ? [start.at, made.end.at] : [made.end.at, start.at];
      return { arcs: [arcPreview(made.arc.center, from, to)], points: [tup(start.at)], hints: [{ kind: "tangent", at: tup(start.at) }] };
    }
    const end = this.end();
    const hints: NonNullable<SketchPreview["hints"]> = this.startHints(true);
    if (!end) return { points: [[start.at[0], start.at[1]]], hints };
    const m = mid(start.at, end.anchor.at);
    if (end.direction) hints.push({ kind: end.direction, at: [m[0], m[1]] });
    // A tangent is about the joint, so its sign sits at the start; perpendicular and parallel are about the line, like horizontal and vertical.
    if (end.auto) hints.push({ kind: end.auto.kind, at: end.auto.kind === "tangent" ? [start.at[0], start.at[1]] : [m[0], m[1]] });
    if (end.anchor.kind === "point" || end.anchor.kind === "origin") hints.push({ kind: "coincident", at: [end.anchor.at[0], end.anchor.at[1]] });
    if (end.anchor.kind === "curve") hints.push({ kind: "onCurve", at: [end.anchor.at[0], end.anchor.at[1]] });
    return { lines: [{ a: [start.at[0], start.at[1]], b: [end.anchor.at[0], end.anchor.at[1]] }], points: [[start.at[0], start.at[1]]], hints };
  }

  override liveFields(): LiveField[] {
    const start = this.start;
    if (!start || this.armed) return [];
    const to = this.end()?.anchor.at ?? this.pointerAt() ?? start.at;
    const v = sub(to, start.at);
    const len = length(v);
    const dir: P = len > EPSILON_MM ? [v[0] / len, v[1] / len] : [1, 0];
    const dims = liveLine(start.at, to, this.ctx.pxPerMm());
    return [
      // The length sits beside the middle of the rubber band, the angle behind the start point on the line's extension.
      { id: "length", value: len, dim: dims.length, at: mid(start.at, to), away: [-dir[1], dir[0]], either: true },
      { id: "angle", value: len > EPSILON_MM ? angleDeg(v) : 0, dim: dims.angle, at: start.at, away: [-dir[0], -dir[1]] },
    ];
  }

  /** The line, then the constraint the end was taken onto with the line just made; the constraint is silent when the solver refuses it. */
  private async drawWithAuto(draw: () => Promise<EditOutcome>, auto: NonNullable<LineEnd["auto"]>): Promise<EditOutcome> {
    const outcome = await draw();
    if (!outcome.ok) return outcome;
    const lines = this.ctx.view().lines;
    const made = lines[lines.length - 1];
    if (!made) return outcome;
    const refs = [auto.ref, made.id];
    // The new end point is free, so one more equation on the direction of the new line cannot be redundant; a refusal is not shown (the line stays), so the engine is not asked to explain it either.
    await this.ctx.run({ kind: "constraint", constraint: { kind: auto.kind, refs } }, () => this.ctx.editor.addConstraint(auto.kind, refs, { explain: false }), { silent: true });
    return outcome;
  }

  protected async commit(): Promise<void> {
    const start = this.start;
    const end = this.end();
    if (!start || !end) return;
    if (distance(start.at, end.anchor.at) < EPSILON_MM || (start.ref !== undefined && start.ref === end.anchor.ref)) return;
    const opts: LineOptions = {};
    if (end.length) opts.length = end.length;
    if (end.angle) opts.angle = end.angle;
    else if (end.direction) opts.angle = deg(directionAngle(end.direction));
    const auto = end.auto;
    const draw = () => this.ctx.run({ kind: "line" }, () => this.ctx.editor.addLine(start.input, end.anchor.input, opts));
    // The line and its constraint are ONE undo step. Without a constraint it stays the plain call.
    const resets = this.resets;
    const outcome = auto ? await this.ctx.editor.group(() => this.drawWithAuto(draw, auto)) : await draw();
    // The chain was ended while the engine was at work: the segment stays, nothing goes on from it.
    if (this.resets !== resets) return;
    this.typed.close();
    if (!outcome.ok) {
      this.reset();
      return;
    }
    // An end on an existing point or the origin finishes the chain (a closed outline ends that way); otherwise the next
    // segment starts at the point just made, which is the end of the newest line.
    const lines = this.ctx.view().lines;
    const last = lines[lines.length - 1];
    const ended = end.anchor.kind === "point" || end.anchor.kind === "origin";
    const next = !ended && last ? anchorOfPoint(this.ctx.view(), last.p2) : null;
    if (next) this.start = next;
    else this.reset();
  }
}

const line: DrawToolModule<"line"> = {
  id: "line",
  glyph: "toolLine",
  draws: true,
  order: 10,
  repeatable: true,
  toolbar: { group: "create", button: true },
  create: (ctx) => new LineTool(ctx),
};

export default line;
