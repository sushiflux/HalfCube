// The tool that edits a pattern after it was made (model/sketch-modify/pattern-edit.ts): a click on an element of a pattern (a source or one of its
// copies; or an element of one selected before the tool started) opens it with the same fields as when it was drawn, filled with what it is now. A
// formula stands in its field as the text it is. Change the values (the count, the spacing, the angle, for a rectangular pattern also the second
// direction) and click the small marker of a place to switch that place off or on; Enter makes ONE undo step, Esc and the right button throw the
// changes away and keep the tool, and Esc again leaves it. An untouched field is never read again from its text: a value that was not changed
// stays the very value (and formula) it was.
//
// What is shown while editing:
//   - a marker on every place except the place of the sources: a small dot when the place is on, a cross when it is off (and the copies it would
//     have, dashed). A click on a marker switches the place, as long as no field is being typed in (a click while typing is Enter, as when drawing).
//   - the copies the changed values make, as the rubber band, as soon as a value differs from the pattern (the copies that are there stay as they
//     are until Enter).
import { angleNumberText, lengthNumberText } from "../../../document/display.ts";
import type { DocumentSettings, Quantity, Scalar, SketchPattern } from "../../../document/types.ts";
import { patternRoom } from "../../../model/pattern-values.ts";
import { editedValues, layoutValues, patternOfElement, patternPlaces, type LayoutValues, type PatternEditInput } from "../../../model/sketch-modify/pattern-edit.ts";
import { applyTransform, copyableSources, type Transform } from "../../../model/sketch-relations.ts";
import type { EditOutcome, SketchView } from "../../../model/index.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import type { P } from "../geometry.ts";
import { circularLiveFields, CircularFields, fieldAt, PlaceFields, rectangularLiveFields } from "../pattern-fields.ts";
import { centreOfSources, CIRCULAR_COUNT_RULE, previewCopies, RECTANGULAR_COUNT_RULE, sourceOfHit } from "../relation-tool.ts";
import { BaseTool, modifyThrough, type DrawToolModule, type LiveField, type Pointer, type PromptId, type ToolContext } from "../tool.ts";
import type { TypedFields } from "../typed-fields.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    patternEdit: true;
  }
  interface DrawPromptIds {
    patternEditChoose: true;
    patternEditValues: true;
  }
}

/** Half the size of the cross that marks a place that is off, px. */
const CROSS_ARM_PX = 5;

/** How near a click must be to a marker to switch its place, px. */
const MARKER_HIT_PX = 12;

const key = (index: readonly number[]): string => index.join(",");

/** A field's text for a stored value: its formula, else the number in the document unit. */
function quantityText(q: Quantity, settings: DocumentSettings | undefined): string {
  if (q.expression !== undefined) return q.expression;
  if (!settings) return String(Math.round(q.value * 1e6) / 1e6);
  return q.unit === "deg" ? angleNumberText(q.value, settings, false) : lengthNumberText(q.value, settings, false);
}

/** Whether a typed count is the one the pattern has: the same number, following the same formula (or none). */
const sameCount = (typed: number | Scalar, value: number, expression: string | undefined): boolean =>
  typeof typed === "number" ? typed === value && expression === undefined : typed.value === value && typed.expression === expression;

const sameQuantity = (a: Quantity | undefined, b: Quantity | undefined): boolean => a === b || (a !== undefined && b !== undefined && a.value === b.value && a.unit === b.unit && a.expression === b.expression);

/** What one field was filled with when the pattern was opened: its text, and the stored value that text stands for. */
interface Filled {
  text: string;
  quantity?: Quantity;
}

interface Opened {
  /** The pattern as it was when it was opened. */
  pattern: SketchPattern;
  fields: PlaceFields | CircularFields;
  filled: Map<string, Filled>;
  /** The places that were off when it was opened, and are off now, by the key of their index. */
  originalOff: ReadonlySet<string>;
  off: Set<string>;
  /** What each field last read as while its text was right: a wrong text is drawn at that value, so the fields stay where they were. */
  lastRead: Map<string, number | Quantity>;
  /**
   * The numbers the copies are laid with, measured from where they lie (layoutValues), for a value the pattern does not store. They stand in the
   * fields, count as "unchanged" and go to the model as its third argument, so a value that is not stored never falls back to a made-up default.
   */
  layout: LayoutValues;
}

export class PatternEditTool extends BaseTool {
  readonly id = "patternEdit" as const;
  /** The fields of the open pattern (those of the rectangular or those of the circular pattern); none before a pattern is opened. */
  override typed: TypedFields | null = null;
  private opened: Opened | null = null;
  private cursor: Pointer | null = null;
  private working = false;

  constructor(ctx: ToolContext) {
    super(ctx);
    // The session builds the tool before it clears the selection: what was selected when the tool started opens its pattern at once.
    const view = ctx.view();
    for (const id of copyableSources(view, ctx.selection())) {
      const found = patternOfElement(view, id);
      if (found) {
        this.open(found);
        break;
      }
    }
  }

  prompt(): PromptId {
    return this.opened ? "patternEditValues" : "patternEditChoose";
  }

  inProgress(): boolean {
    return this.opened !== null;
  }

  /** Back to choosing (Esc, the right button, undo, a tool change): the changes are thrown away. */
  reset(): void {
    const fields = this.typed;
    this.opened = null;
    this.typed = null;
    if (fields) {
      (fields as PlaceFields).onClose = null;
      fields.close();
    }
  }

  override highlight(): string[] {
    return this.opened ? [...this.opened.pattern.sources] : [];
  }

  // ------------------------------------------------------------------------------------------------ opening

  private open(pattern: SketchPattern): void {
    const settings = this.ctx.settings?.();
    const rectangular = pattern.kind === "rectangular";
    const sources = pattern.sources;
    const off = new Set(pattern.instances.filter((i) => i.suppressed === true).map((i) => key(i.index)));
    // What the other patterns of the sketch leave: this pattern's own copies are not "other"; the places that are off copy nothing.
    const room = () => {
      const view = this.ctx.view();
      const others = { ...view, patterns: view.patterns.filter((p) => p.id !== pattern.id) };
      const found = patternRoom(others, sources);
      return { perPlace: found.perPlace, maxPlaces: found.maxPlaces + (this.opened?.off.size ?? off.size) };
    };
    const fields = rectangular
      ? new PlaceFields(
          [
            { id: "count", kind: "count", rule: RECTANGULAR_COUNT_RULE },
            { id: "spacing", kind: "length", sign: "positive" },
            { id: "angle", kind: "angle", sign: "any" },
            { id: "count2", kind: "count", rule: RECTANGULAR_COUNT_RULE },
            { id: "spacing2", kind: "length", sign: "positive" },
          ],
          () => this.ctx.settings?.(),
          () => this.ctx.scope?.(),
          room,
        )
      : new CircularFields(
          [
            { id: "count", kind: "count", rule: CIRCULAR_COUNT_RULE, formulaMin: 1 },
            { id: "angle", kind: "angle", sign: "positive" },
          ],
          () => this.ctx.settings?.(),
          () => this.ctx.scope?.(),
          room,
        );
    fields.keepsTexts = true;
    const filled = new Map<string, Filled>();
    const fillCount = (id: string, value: number, expression: string | undefined): void => {
      fill(id, expression ?? String(value));
      (fields as PlaceFields).filled.set(id as never, { text: expression ?? String(value), count: { value, ...(expression !== undefined ? { expression } : {}) } });
    };
    const fill = (id: string, text: string, quantity?: Quantity): void => {
      filled.set(id, { text, ...(quantity ? { quantity } : {}) });
      (fields as TypedFields).baseline.set(id, text);
      if (quantity) (fields as PlaceFields).filled.set(id as never, { text, quantity });
      (fields as TypedFields).setText(id, text);
    };
    // What the pattern does not store is measured from where its copies lie; the old defaults stay only for a pattern that has no copy to measure.
    const layout = layoutValues(this.ctx.view(), pattern);
    fillCount("count", pattern.count1, pattern.count1Expression);
    if (pattern.kind === "rectangular") {
      const spacing1 = pattern.spacing1 ?? layout.spacing1 ?? { value: 10, unit: "mm" as const };
      const direction1 = pattern.direction1 ?? layout.direction1 ?? { value: 0, unit: "deg" as const };
      fill("spacing", quantityText(spacing1, settings), spacing1);
      fill("angle", quantityText(direction1, settings), direction1);
      fillCount("count2", pattern.count2 ?? 1, pattern.count2Expression);
      // A pattern with one row has no spacing 2 of its own: the field is empty and follows spacing 1, as when it is drawn.
      const spacing2 = pattern.spacing2 ?? layout.spacing2;
      if (spacing2) fill("spacing2", quantityText(spacing2, settings), spacing2);
    } else {
      const angle = pattern.angle ?? layout.angle ?? { value: 360, unit: "deg" as const };
      fill("angle", quantityText(angle, settings), angle);
    }
    // Filled, not open: typing is opened by the first key, a Tab or a click on a field, and a click elsewhere is a click (on a marker, say).
    fields.active = null;
    fields.selected = "count";
    fields.onClose = () => {
      this.opened = null;
      this.typed = null;
    };
    this.typed = fields;
    this.opened = { pattern, fields, filled, originalOff: off, off: new Set(off), lastRead: new Map(), layout };
  }

  // ------------------------------------------------------------------------------------------------ the values

  /** The quantity a field stands for: the stored one while its text is as it was filled, else what the text reads as (undefined: nothing, or wrong). */
  private quantity(o: Opened, id: string): Quantity | undefined {
    const text = (o.fields as TypedFields).text(id);
    if (text.trim() === "") return undefined;
    const filled = o.filled.get(id);
    if (filled?.quantity && text === filled.text) return filled.quantity;
    return (o.fields as TypedFields).value(id);
  }

  /** A field's value as it is shown: what it reads as, else the last value it read as (a wrong text stays where it was), else the fallback. */
  private held<T extends number | Quantity>(o: Opened, id: string, read: T | undefined, fallback: T): T {
    if (read !== undefined) {
      o.lastRead.set(id, read);
      return read;
    }
    return (o.lastRead.get(id) as T | undefined) ?? fallback;
  }

  /**
   * What the fields say now, for the model: only what differs from the pattern (a value left alone is not in it, so its formula is never touched),
   * plus the places that are off when that differs. Null while a field holds a wrong text.
   */
  private input(o: Opened): PatternEditInput | null {
    const f = o.fields as TypedFields;
    if (f.hasError()) return null;
    const p = o.pattern;
    const input: PatternEditInput = { pattern: p.id };
    const count1 = f.countInput("count");
    if (count1 !== undefined && !sameCount(count1, p.count1, p.count1Expression)) input.count1 = count1;
    if (p.kind === "rectangular") {
      const count2 = f.countInput("count2");
      if (count2 !== undefined && !sameCount(count2, p.count2 ?? 1, p.count2Expression)) input.count2 = count2;
      const direction1 = this.quantity(o, "angle");
      if (direction1 && !sameQuantity(direction1, p.direction1 ?? o.layout.direction1)) input.direction1 = direction1;
      const spacing1 = this.quantity(o, "spacing");
      if (spacing1 && !sameQuantity(spacing1, p.spacing1 ?? o.layout.spacing1)) input.spacing1 = spacing1;
      // An empty second spacing follows the first one (as when drawing); it matters only when there are rows.
      const rows = f.count("count2") ?? p.count2 ?? 1;
      const follow = spacing1 ?? p.spacing1 ?? o.layout.spacing1;
      const spacing2 = this.quantity(o, "spacing2") ?? (rows > 1 && follow ? { ...follow } : undefined);
      if (rows > 1 && spacing2 && !sameQuantity(spacing2, p.spacing2 ?? o.layout.spacing2)) input.spacing2 = spacing2;
    } else {
      const angle = this.quantity(o, "angle");
      if (angle && !sameQuantity(angle, p.angle ?? o.layout.angle)) input.angle = angle;
    }
    if (o.off.size !== o.originalOff.size || [...o.off].some((k) => !o.originalOff.has(k))) {
      input.suppressed = [...o.off].map((k) => k.split(",").map(Number));
    }
    return input;
  }

  /** Whether any value (not a place) differs from the pattern. */
  private valuesChanged(input: PatternEditInput): boolean {
    const { pattern: _id, suppressed: _off, ...values } = input;
    return Object.keys(values).length > 0;
  }

  /** The numbers the live fields show: what the fields read as, else what they last read as, else the pattern's own. */
  private live(o: Opened): { count1: number; count2: number; direction1: Quantity; spacing1: Quantity; spacing2: Quantity; angle: Quantity } {
    const f = o.fields as TypedFields;
    const p = o.pattern;
    const count1 = this.held(o, "count", f.count("count"), p.count1);
    const count2 = this.held(o, "count2", f.count("count2"), p.count2 ?? 1);
    const direction1 = this.held<Quantity>(o, "angle", this.quantity(o, "angle"), (p.kind === "rectangular" ? (p.direction1 ?? o.layout.direction1) : (p.angle ?? o.layout.angle)) ?? { value: p.kind === "rectangular" ? 0 : 360, unit: "deg" });
    const spacing1 = this.held<Quantity>(o, "spacing", this.quantity(o, "spacing"), p.spacing1 ?? o.layout.spacing1 ?? { value: 10, unit: "mm" });
    const spacing2 = this.held<Quantity>(o, "spacing2", this.quantity(o, "spacing2"), p.spacing2 ?? o.layout.spacing2 ?? spacing1);
    return { count1, count2, direction1, spacing1, spacing2, angle: direction1 };
  }

  private centre(o: Opened): P {
    const c = o.pattern.center === undefined ? undefined : this.ctx.view().points.find((q) => q.id === o.pattern.center);
    return c ? [c.x, c.y] : [0, 0];
  }

  private base(o: Opened): P {
    return centreOfSources(this.ctx.view(), o.pattern.sources);
  }

  // ------------------------------------------------------------------------------------------------ what is shown

  override liveFields(): LiveField[] {
    const o = this.opened;
    if (!o) return [];
    const v = this.live(o);
    if (o.pattern.kind === "circular") return circularLiveFields(v.count1, v.angle.value, this.centre(o), this.base(o), this.ctx.pxPerMm());
    // The fields stand in the frame of the pattern's own direction: nothing here follows the pointer.
    return rectangularLiveFields({ count1: v.count1, count2: v.count2, direction1Deg: v.direction1.value, spacing1Mm: v.spacing1.value, spacing2Mm: v.spacing2.value }, this.base(o), v.direction1.value);
  }

  /** The places of the pattern with the values the fields say now (the stored ones while a value is wrong), each with its transformation. */
  private places(o: Opened): { index: number[]; transform: Transform }[] {
    const input = this.input(o) ?? { pattern: o.pattern.id };
    const { suppressed: _off, ...values } = input;
    const centre = o.pattern.kind === "circular" ? this.centre(o) : null;
    return patternPlaces(editedValues(o.pattern, values, o.layout), centre);
  }

  override preview(): SketchPreview | null {
    const o = this.opened;
    if (!o) return null;
    const view: SketchView = this.ctx.view();
    const sources = o.pattern.sources;
    const input = this.input(o);
    const changed = input !== null && this.valuesChanged(input);
    const places = this.places(o);
    const stored = new Set(o.pattern.instances.filter((i) => i.suppressed !== true).map((i) => key(i.index)));
    const isOff = (index: readonly number[]): boolean => o.off.has(key(index));
    // The copies that the sketch does not have yet or that the new values move: the rubber band. The places that are off: the same, dashed.
    const drawn = places.filter((p) => !isOff(p.index) && (changed || !stored.has(key(p.index)))).map((p) => p.transform);
    const ghosts = places.filter((p) => isOff(p.index)).map((p) => p.transform);
    const copies = previewCopies(view, sources, drawn, false);
    const dashed = previewCopies(view, sources, ghosts, false);
    const from = this.base(o);
    // A place that is on shows a small dot, a place that is off a cross: two shapes, not two sizes of one.
    const marks = places
      .filter((p) => !isOff(p.index))
      .map((p) => {
        const at = applyTransform(p.transform, from);
        return { at: [at[0], at[1]] as [number, number], active: false };
      });
    const arm = CROSS_ARM_PX / Math.max(this.ctx.pxPerMm(), 1e-9);
    const crosses = places
      .filter((p) => isOff(p.index))
      .flatMap((p) => {
        const at = applyTransform(p.transform, from);
        return [
          { a: [at[0] - arm, at[1] - arm] as [number, number], b: [at[0] + arm, at[1] + arm] as [number, number] },
          { a: [at[0] - arm, at[1] + arm] as [number, number], b: [at[0] + arm, at[1] - arm] as [number, number] },
        ];
      });
    return {
      lines: [...(copies.lines ?? []), ...(dashed.lines ?? []).map((l) => ({ ...l, construction: true })), ...crosses],
      circles: [...(copies.circles ?? []), ...(dashed.circles ?? []).map((c) => ({ ...c, construction: true }))],
      arcs: [...(copies.arcs ?? []), ...(dashed.arcs ?? []).map((a) => ({ ...a, construction: true }))],
      ellipses: [...(copies.ellipses ?? []), ...(dashed.ellipses ?? []).map((e) => ({ ...e, construction: true }))],
      points: [...(copies.points ?? []), ...(dashed.points ?? [])],
      marks,
    };
  }

  // ------------------------------------------------------------------------------------------------ pointer

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
  }

  /** The key of the place whose marker the pointer is on, or null. */
  private markerAt(o: Opened, pointer: Pointer): string | null {
    const pxPerMm = this.ctx.pxPerMm();
    if (!(pxPerMm > 0)) return null;
    const from = this.base(o);
    let best: { key: string; d: number } | null = null;
    for (const p of this.places(o)) {
      const at = applyTransform(p.transform, from);
      const d = Math.hypot(at[0] - pointer.at[0], at[1] - pointer.at[1]) * pxPerMm;
      if (d <= MARKER_HIT_PX && (!best || d < best.d)) best = { key: key(p.index), d };
    }
    return best?.key ?? null;
  }

  override async down(pointer: Pointer): Promise<void> {
    if (this.working) return;
    this.cursor = pointer;
    const o = this.opened;
    if (!o) {
      // Choosing: an element of a pattern opens it (anything else does nothing).
      const id = sourceOfHit(pointer.hit);
      const found = id === null ? null : patternOfElement(this.ctx.view(), id);
      if (found) this.open(found);
      return;
    }
    // A click on a value field types into it (the fields take no pointer of their own); it is no click on the sketch.
    const field = fieldAt(this.liveFields(), pointer.at, this.ctx.pxPerMm());
    if (field !== null) {
      (o.fields as TypedFields).setText(field, (o.fields as TypedFields).text(field));
      return;
    }
    const place = this.markerAt(o, pointer);
    if (place === null) return;
    if (!o.off.delete(place)) o.off.add(place);
  }

  // ------------------------------------------------------------------------------------------------ making

  override async commitTyped(): Promise<void> {
    if (!this.opened || !(this.opened.fields as TypedFields).hasValues) return;
    await this.make();
  }

  /** Enter while no field is open. */
  async finish(): Promise<void> {
    await this.make();
  }

  private async make(): Promise<void> {
    const o = this.opened;
    if (!o || this.ctx.editor.grouping || this.working) return;
    const input = this.input(o);
    if (!input) return;
    // Nothing changed: nothing to make (no undo step), the tool goes back to selecting.
    if (!this.valuesChanged(input) && input.suppressed === undefined) {
      this.reset();
      this.ctx.done();
      return;
    }
    this.working = true;
    let outcome: EditOutcome;
    try {
      outcome = await this.ctx.run({ kind: "patternEdit" }, () => modifyThrough(this.ctx, "pattern-edit", input));
    } finally {
      this.working = false;
    }
    // A refusal is told by the editor; the values stay as they are, so they can be corrected.
    if (!outcome.ok) return;
    this.reset();
    this.ctx.done();
  }
}

const patternEdit: DrawToolModule<"patternEdit"> = {
  id: "patternEdit",
  glyph: "toolPatternEdit",
  draws: false,
  order: 240,
  repeatable: true,
  toolbar: { group: "modify", family: "transform" },
  create: (ctx) => new PatternEditTool(ctx),
};

export default patternEdit;
