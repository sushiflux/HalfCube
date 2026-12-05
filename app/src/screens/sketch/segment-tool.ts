// The base of the tools that draw one straight segment of the sketch by a start and an end point and let its length and angle be typed while
// the rubber band follows the pointer: the centre line and the line drawn from its middle. It is the line tool without the chain
// (one segment, then the select tool takes over) and with a hook for what the segment is made of, so both tools share the reading of
// the pointer, the typed values, the horizontal and vertical inference and the value fields. It lives beside the tools, not in draw/ (every
// file there has to be a tool module).
import { deg, type mm } from "../../document/index.ts";
import type { SketchPreview } from "../../viewport/sketch/types.ts";
import { liveLine } from "./field-layout.ts";
import { angleDeg, distance, dot, length, mid, polar, sub, type P } from "./geometry.ts";
import { anchorOf, directionAngle, inferDirection, type Anchor, type Direction } from "./snap.ts";
import type { CursorSpot, LiveField } from "./tool.ts";
import { EPSILON_MM, TwoPointTool } from "./two-point-tool.ts";
import { TypedFields } from "./typed-fields.ts";

/** Where the segment ends, with what was typed for it. */
export interface SegmentEnd {
  anchor: Anchor;
  direction: Direction;
  /** The typed length of the whole segment. */
  length?: ReturnType<typeof mm>;
  angle?: ReturnType<typeof deg>;
}

export abstract class SegmentTool extends TwoPointTool {
  override readonly typed = new TypedFields(
    [
      { id: "length", kind: "length", sign: "positive" },
      { id: "angle", kind: "angle", sign: "any" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
  );

  /** How many times the distance from the start to the end the whole segment is long: 1 for a segment from its start, 2 from its middle. */
  protected abstract readonly span: 1 | 2;

  /** The rubber band is drawn dash-dot like a centre line (only the centre line tool sets this). */
  protected readonly centerline: boolean = false;

  /** The two ends of the segment drawn for a start and a pointer position. */
  protected abstract segment(start: P, to: P): readonly [P, P];

  /** Sends the segment to the editor; true when it was taken. */
  protected abstract send(start: Anchor, end: SegmentEnd): Promise<boolean>;

  /** The end point the pointer or the typed values stand for. */
  protected end(): SegmentEnd | null {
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
      const len = length_ ? length_.value / this.span : dot(toCursor, polar([0, 0], 1, dir));
      if (!(len > EPSILON_MM)) return null;
      const at = polar(s, len, dir);
      return { anchor: { kind: "free", input: { x: at[0], y: at[1] }, at }, direction: null, ...(length_ ? { length: length_ } : {}), ...(angle ? { angle } : {}) };
    }
    if (under.kind === "free") {
      const inferred = inferDirection(s, under.at, this.ctx.pxPerMm());
      if (inferred.direction) return { anchor: { kind: "free", input: { x: inferred.end[0], y: inferred.end[1] }, at: inferred.end }, direction: inferred.direction };
    }
    return { anchor: under, direction: null };
  }

  /** A free end near the horizontal or vertical through the start is taken onto it, so the square sits there too. */
  override cursorAt(): CursorSpot | null {
    const spot = super.cursorAt();
    if (!spot || spot.snapped || !this.start || this.typed.value("length") || this.typed.value("angle")) return spot;
    const inferred = inferDirection(this.start.at, spot.at, this.ctx.pxPerMm());
    return inferred.direction ? { at: inferred.end, snapped: true } : spot;
  }

  override preview(): SketchPreview | null {
    const end = this.end();
    const start = this.start;
    if (!start) return null;
    const hints: NonNullable<SketchPreview["hints"]> = this.startHints();
    const first: [number, number] = [start.at[0], start.at[1]];
    if (!end) return { points: [first], hints };
    const m = mid(start.at, end.anchor.at);
    if (end.direction) hints.push({ kind: end.direction, at: [m[0], m[1]] });
    if (end.anchor.kind === "point" || end.anchor.kind === "origin") hints.push({ kind: "coincident", at: [end.anchor.at[0], end.anchor.at[1]] });
    if (end.anchor.kind === "curve") hints.push({ kind: "onCurve", at: [end.anchor.at[0], end.anchor.at[1]] });
    const [a, b] = this.segment(start.at, end.anchor.at);
    return { lines: [{ a: [a[0], a[1]], b: [b[0], b[1]], ...(this.centerline ? { centerline: true } : {}) }], points: [first], hints };
  }

  override liveFields(): LiveField[] {
    const start = this.start;
    if (!start) return [];
    const to = this.end()?.anchor.at ?? this.pointerAt() ?? start.at;
    const v = sub(to, start.at);
    const len = length(v);
    const dir: P = len > EPSILON_MM ? [v[0] / len, v[1] / len] : [1, 0];
    const [a, b] = this.segment(start.at, to);
    const dims = liveLine(a, b, this.ctx.pxPerMm());
    const angleDims = liveLine(start.at, to, this.ctx.pxPerMm());
    return [
      // The length of the whole segment beside its middle, the angle behind the start point on the line's extension.
      { id: "length", value: len * this.span, dim: dims.length, at: mid(a, b), away: [-dir[1], dir[0]], either: true },
      { id: "angle", value: len > EPSILON_MM ? angleDeg(v) : 0, dim: angleDims.angle, at: start.at, away: [-dir[0], -dir[1]] },
    ];
  }

  protected async commit(): Promise<void> {
    const start = this.start;
    const end = this.end();
    if (!start || !end) return;
    if (distance(start.at, end.anchor.at) < EPSILON_MM || (start.ref !== undefined && start.ref === end.anchor.ref)) return;
    const ok = await this.send(start, end);
    this.typed.close();
    this.reset();
    if (ok) this.ctx.done();
  }

  /** The angle the editor gets for what the end says: the typed angle, or the one of an inferred horizontal or vertical direction. */
  protected angleOf(end: SegmentEnd): ReturnType<typeof deg> | undefined {
    return end.angle ?? (end.direction ? deg(directionAngle(end.direction)) : undefined);
  }
}
