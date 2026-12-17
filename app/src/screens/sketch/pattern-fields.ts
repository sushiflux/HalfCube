// What the tools that make a pattern (draw/patternRect.ts, draw/patternCirc.ts) and the tool that edits one (modify/patternEdit.ts) share: the typed
// fields with their rules, and where the value fields stand. One place, so drawing and editing a pattern show the same fields in the same places.
//
// Where the fields stand (rectangular pattern):
//   - the count and the spacing of direction 1 stand beside the row of copies on the side AWAY from the other rows, so they follow the direction of the
//     row and lie on no place; its angle stands at a fixed distance from the start in the quarter opposite to the one the places lie in;
//   - no field lies on a place of the pattern, whatever the direction (tests/unit/sketch/pattern-field-places.test.ts);
//   - the count and the spacing of direction 2 stand in a FRAME that does not depend on the pointer: the angle that was typed (editing: the pattern's
//     own angle), else 0 degrees. A field that ran away from the pointer whenever it moved towards it could not be reached; now it stays, and a
//     click in it types into it.
//   - while the pointer is on a field (or near it) the tool keeps the direction it had, see fieldAt: the value fields are the only thing a
//     pointer that stops on them can mean.
import type { CountParse } from "../../document/index.ts";
import type { Quantity, Scalar } from "../../document/types.ts";
import { MAX_PATTERN_COPIED_VALUES, type PatternRoom } from "../../model/pattern-values.ts";
import { MAX_PATTERN_INSTANCES } from "../../model/sketch-shapes/pattern.ts";
import { LIVE_ANGLE_LABEL_PX, LIVE_LABEL_HALF_H_PX, LIVE_LABEL_HALF_W_PX, liveDimensionGraphic } from "../../viewport/sketch/dimensions.ts";
import type { LiveDimension } from "../../viewport/sketch/types.ts";
import { liveClearOffset, liveStackBehind, upperNormal } from "./field-layout.ts";
import type { P } from "./geometry.ts";
import { DEFAULT_COUNT } from "./relation-tool.ts";
import type { LiveField } from "./tool.ts";
import { TypedFields, type FieldDef, type FieldParse } from "./typed-fields.ts";

// ---------------------------------------------------------------------------------------------------------------------
// The typed fields

export type PlaceField = "count" | "spacing" | "angle" | "count2" | "spacing2";
export type CircularField = "count" | "angle";

/**
 * What the fields of a pattern add to TypedFields: a hook for when they are closed, and (editing) that typing the first character into one field
 * keeps what the other fields already say (a pattern that is opened for editing starts with every field filled).
 */
class PatternFields<Id extends string> extends TypedFields<Id> {
  /** Called when the fields are closed (Esc, the right button, a commit): the editing tool drops what it holds then. */
  onClose: (() => void) | null = null;
  /** The first typed character replaces only the field it goes to (editing); else it starts from nothing, as the drawing tools do. */
  keepsTexts = false;
  /**
   * What a field was filled with and the stored value it stands for (editing): a text still as it was filled is that value and is not read again, so
   * a formula that is not touched needs no names to be read with and a rounded number never changes the value.
   */
  readonly filled = new Map<Id, { text: string; quantity: Quantity } | { text: string; count: Scalar }>();

  override parse(id: Id): FieldParse | null {
    const kept = this.filled.get(id);
    if (kept && this.text(id) === kept.text) {
      if ("quantity" in kept) return { ok: true, value: kept.quantity };
      return { ok: true, count: kept.count.value, ...(kept.count.expression !== undefined ? { expression: kept.count.expression } : {}) };
    }
    return super.parse(id);
  }

  override close(): void {
    super.close();
    this.onClose?.();
  }

  override open(first: string, field: Id = this.selected): void {
    if (!this.keepsTexts) {
      super.open(first, field);
      return;
    }
    const kept = this.defs.filter((d) => d.id !== field && this.text(d.id) !== "").map((d) => [d.id, this.text(d.id)] as const);
    super.open(first, field);
    for (const [id, text] of kept) this.setText(id, text);
    this.focus(field);
  }
}

type FieldsArgs<Id extends string> = [defs: readonly FieldDef<Id>[], settings: ConstructorParameters<typeof TypedFields<Id>>[1], scope: ConstructorParameters<typeof TypedFields<Id>>[2], room: () => PatternRoom];

/**
 * The typed fields of the rectangular pattern. Each count is checked alone (a whole number from 1); the places they give together, count times
 * count 2, must be 2 to 500 (the shape refuses anything else), and that is said on both fields while either one is typed: the message names the
 * product, so it is true at every keystroke. A product within that but above what the sketch leaves room for with these sources (room) is
 * said the same way, with the most places that fit.
 */
export class PlaceFields extends PatternFields<PlaceField> {
  private readonly room: () => PatternRoom;

  constructor(...[defs, settings, scope, room]: FieldsArgs<PlaceField>) {
    super(defs, settings, scope);
    this.room = room;
  }

  /** Whether a count of the two follows a formula. */
  private get hasFormula(): boolean {
    return (["count", "count2"] as const).some((id) => {
      const read = super.parse(id);
      return read?.ok === true && "count" in read && read.expression !== undefined;
    });
  }

  /** Whether the counts make a pattern: at least one copy, or a formula that may give one later. */
  get makesPattern(): boolean {
    return (this.count("count") ?? DEFAULT_COUNT) * (this.count("count2") ?? 1) >= 2 || this.hasFormula;
  }

  override parse(id: PlaceField): FieldParse | null {
    const own = super.parse(id);
    if ((id !== "count" && id !== "count2") || (own !== null && !own.ok)) return own;
    // Nothing of the two typed: the defaults (2 and 1) are a valid pattern.
    if (this.text("count").trim() === "" && this.text("count2").trim() === "") return own;
    // Each count alone (super.parse: this parse adds the places together, and would ask itself again).
    const alone = (field: PlaceField, fallback: number): number | null => {
      if (this.text(field).trim() === "") return fallback;
      const read = super.parse(field);
      return read?.ok && "count" in read ? read.count : null;
    };
    const a = alone("count", DEFAULT_COUNT);
    const b = alone("count2", 1);
    // The other count is wrong: its own message is the one to read.
    if (a === null || b === null) return own;
    const product = a * b;
    const wrong = (error: "totalTooFew" | "totalTooMany", min: number): CountParse => ({
      ok: false,
      error,
      text: this.text(id),
      rule: { min, max: MAX_PATTERN_INSTANCES, word: "places" },
      total: { a, b, product },
    });
    if (product > MAX_PATTERN_INSTANCES) return wrong("totalTooMany", 2);
    // Counts that follow a formula may leave the sources alone: the copies come when the formula gives more.
    if (product < 2 && !this.hasFormula) return wrong("totalTooFew", 2);
    const room = this.room();
    if (product > room.maxPlaces) {
      return {
        ok: false,
        error: "valuesTooMany",
        text: this.text(id),
        rule: { min: 2, max: Math.max(2, room.maxPlaces), word: "places" },
        total: { a, b, product },
        values: { places: room.maxPlaces, perPlace: room.perPlace, max: MAX_PATTERN_COPIED_VALUES },
      };
    }
    return own;
  }
}

/** The largest total angle of a circular pattern, degrees: a full turn. */
export const MAX_ANGLE_DEG = 360;

/**
 * The typed fields of the circular pattern. The count (2 to 500 by its rule) must also fit what the sketch leaves room for with these sources
 * (room), and the angle is at most a full turn: both are said at the field while typed, with the limit, instead of making nothing.
 */
export class CircularFields extends PatternFields<CircularField> {
  private readonly room: () => PatternRoom;

  constructor(...[defs, settings, scope, room]: FieldsArgs<CircularField>) {
    super(defs, settings, scope);
    this.room = room;
  }

  override parse(id: CircularField): FieldParse | null {
    const own = super.parse(id);
    if (own === null || !own.ok) return own;
    if (id === "angle" && "value" in own && own.value.value > MAX_ANGLE_DEG) return { ok: false, error: "angleTooLarge", text: this.text(id), max: MAX_ANGLE_DEG };
    if (id === "count" && "count" in own) {
      const room = this.room();
      if (own.count > room.maxPlaces) {
        return {
          ok: false,
          error: "valuesTooMany",
          text: this.text(id),
          rule: { min: 2, max: Math.max(2, room.maxPlaces), word: "places" },
          values: { places: room.maxPlaces, perPlace: room.perPlace, max: MAX_PATTERN_COPIED_VALUES },
        };
      }
    }
    return own;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Where the value fields stand

/** The numbers the fields of a rectangular pattern show: counts, the spacings in mm, the angle of direction 1 in degrees. */
export interface RectangularLive {
  count1: number;
  count2: number;
  direction1Deg: number;
  spacing1Mm: number;
  spacing2Mm: number;
}

const linear = (a: P, b: P, n: P, offsetPx: number): LiveDimension => ({ shape: "linear", a: [a[0], a[1]], b: [b[0], b[1]], n: [n[0], n[1]], offsetPx });
const mid = (a: P, b: P): P => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const along = (base: P, dir: P, dist: number): P => [base[0] + dir[0] * dist, base[1] + dir[1] * dist];
const unit = (deg: number): P => [Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180)];

/**
 * The five fields of a rectangular pattern, in the order of their typed fields. `base` is the middle of the sources; `frameDeg` the angle of the
 * frame the fields of the second direction stand in (see the top of this file): it never depends on the pointer.
 */
export function rectangularLiveFields(v: RectangularLive, base: P, frameDeg: number): LiveField[] {
  const dir1 = unit(v.direction1Deg);
  const across1: P = [-dir1[1], dir1[0]];
  const first = along(base, dir1, v.spacing1Mm);
  const last = along(base, dir1, v.spacing1Mm * (v.count1 - 1));
  // Where the lines of the count and the spacing of direction 1 stand: fields never lie on each other, whatever the direction (field-layout.ts).
  // They stand on the side AWAY from the other rows (the second direction grows to across1), so they never lie on a place.
  const behind1: P = [-across1[0], -across1[1]];
  const rows1 = liveStackBehind(behind1);
  const opposite: P = unit(v.direction1Deg + 225);
  const fields: LiveField[] = [
    { id: "count", value: v.count1, dim: linear(base, last, behind1, rows1[0]), at: mid(base, last), away: behind1 },
    { id: "spacing", value: v.spacing1Mm, dim: linear(base, first, behind1, rows1[1]), at: mid(base, first), away: behind1 },
    {
      // The angle has no arc of its own: its number (with the sign of an angle before it) stands in the quarter OPPOSITE to the one the places lie in (their
      // quarter is spanned by the row and its across direction), a fixed distance from the start. So it lies on no place, no other field comes to it, and
      // it does not move when the count or the spacing is typed.
      id: "angle",
      value: v.direction1Deg,
      dim: linear(base, base, opposite, ANGLE_FIELD_PX),
      at: base,
      away: opposite,
    },
  ];
  // The second direction is always shown, from the first moment (its count is 1 until a number is typed there): its two values stand on dimension
  // lines of their own, so they can be seen, clicked and typed into like the first direction's. With count 1 the row's line is drawn as for two
  // places, the place the next row would take. The lines stand in the frame: along its quarter turn from the middle of the sources, behind them
  // (the side the frame's own direction points away from), so nothing here moves when the pointer does.
  const frame = unit(frameDeg);
  const across: P = [-frame[1], frame[0]];
  const back: P = [-across[0], -across[1]];
  // Their lines stand on the side of the frame that points AWAY from the places of direction 1 (which grow along the frame), whatever the frame's angle.
  const behindFrame: P = [-frame[0], -frame[1]];
  const rows2 = liveStackBehind(behindFrame);
  const tip = along(base, across, v.spacing2Mm * (Math.max(v.count2, 2) - 1));
  const one = along(base, across, v.spacing2Mm);
  fields.push(
    { id: "count2", value: v.count2, dim: linear(base, tip, behindFrame, rows2[0]), at: mid(base, tip), away: back },
    { id: "spacing2", value: v.spacing2Mm, dim: linear(base, one, behindFrame, rows2[1]), at: mid(base, one), away: back },
  );
  return fields;
}

/** The two fields of a circular pattern: the count beside the angle, the angle on its arc. `from` is the middle of the sources, `centre` the point they turn about. */
export function circularLiveFields(count: number, angleDeg: number, centre: P, from: P, pxPerMm: number): LiveField[] {
  const reach = Math.max(Math.hypot(from[0] - centre[0], from[1] - centre[1]), 1);
  const start = Math.atan2(from[1] - centre[1], from[0] - centre[0]);
  const sweep = (angleDeg * Math.PI) / 180;
  // The arc goes just beyond the ring the places stand on, so the numbers of the angle and of the count stand outside the ring and not on its places.
  const radiusPx = Math.min(400, Math.max(45, reach * (pxPerMm > 0 ? pxPerMm : 1) + 24));
  const arc = { shape: "angle" as const, vertex: [centre[0], centre[1]] as [number, number], start, sweep, radiusPx, reach: [reach, reach] as [number, number] };
  const middle = start + sweep / 2;
  const away: P = [Math.cos(middle), Math.sin(middle)];
  const at: P = [centre[0] + away[0] * reach * 0.6, centre[1] + away[1] * reach * 0.6];
  // The angle stands on its arc, its number beyond the arc along the middle direction. The count has no line of its own to stand on, so its
  // number stands beside the angle's, to the side of the middle direction and far enough off for the two fields not to cover each other (a
  // zero-length dimension at the angle's place, pushed by that distance).
  const reachMm = (radiusPx + LIVE_ANGLE_LABEL_PX) / (pxPerMm > 0 ? pxPerMm : 1);
  const anchor: [number, number] = [centre[0] + away[0] * reachMm, centre[1] + away[1] * reachMm];
  const side = upperNormal(away);
  const beside: LiveDimension = { shape: "linear", a: anchor, b: anchor, n: side, offsetPx: liveClearOffset(side) };
  return [
    { id: "count", value: count, dim: beside, at, away },
    { id: "angle", value: angleDeg, dim: arc, at: [centre[0] + away[0] * reach * 0.9, centre[1] + away[1] * reach * 0.9], away },
  ];
}

/** How far from the start of the pattern the number of its angle stands, px. */
const ANGLE_FIELD_PX = 120;

/** How far around a value field, px, the pointer already counts as on it. */
export const FIELD_TOUCH_MARGIN_PX = 10;

/**
 * The field the pointer (sketch coordinates) is on, or within FIELD_TOUCH_MARGIN_PX of: the nearest one when it is near several, null for none.
 * The place of a field is where the layer puts its text (the label of its live dimension), and a field is LIVE_LABEL_HALF_W_PX wide and
 * LIVE_LABEL_HALF_H_PX high on each side of it. The fields themselves take no pointer (the sketch view does), so the tool asks.
 */
export function fieldAt(fields: readonly LiveField[], at: P, pxPerMm: number): string | null {
  if (!(pxPerMm > 0)) return null;
  let best: { id: string; d: number } | null = null;
  for (const f of fields) {
    const label = liveDimensionGraphic(f.id, f.dim, 1 / pxPerMm, false).label;
    const dx = Math.abs(at[0] - label[0]) * pxPerMm;
    const dy = Math.abs(at[1] - label[1]) * pxPerMm;
    if (dx > LIVE_LABEL_HALF_W_PX + FIELD_TOUCH_MARGIN_PX || dy > LIVE_LABEL_HALF_H_PX + FIELD_TOUCH_MARGIN_PX) continue;
    const d = Math.hypot(dx, dy);
    if (!best || d < best.d) best = { id: f.id, d };
  }
  return best?.id ?? null;
}
