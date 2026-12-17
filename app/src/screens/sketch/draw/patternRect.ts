// The rectangular pattern tool: choose what to copy (select it first, or click it after starting the tool and click empty space), then
// the rubber band shows the copies. Where the pointer lies from the middle of the sources sets the direction (snapped to the axes
// within 3 degrees); a click, or Enter with typed values, makes the pattern. Typed: the count (a whole number), the spacing, the
// direction, and for a second row the count and spacing of direction 2 (a quarter turn from direction 1). The spacing starts at 10 mm
// and the count at 2. Every value may be a formula; a count is a whole number (a field of its own kind, without a unit), and the two counts
// together give 2 to 500 places and no more than the solver takes for the sources (model/pattern-values.ts).
import { deg, mm } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import { patternRoom } from "../../../model/pattern-values.ts";
import { rectangularInstances } from "../../../model/sketch-relations.ts";
import { DEFAULT_SPACING_MM, type PatternShapeInput } from "../../../model/sketch-shapes/pattern.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { angleDeg, sub, type P } from "../geometry.ts";
import { fieldAt, PlaceFields, rectangularLiveFields, type PlaceField } from "../pattern-fields.ts";
import { centreOfSources, DEFAULT_COUNT, previewCopies, RECTANGULAR_COUNT_RULE, RelationTool } from "../relation-tool.ts";
import type { DrawToolModule, LiveField, Pointer, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    patternRect: true;
  }
  interface DrawPromptIds {
    patternRectChoose: true;
    patternRectValues: true;
  }
}

/** The direction is taken as exactly along an axis when the pointer is this close to it (degrees). */
const AXIS_SNAP_DEG = 3;

type Field = PlaceField;

interface Layout {
  count1: number;
  count2: number;
  direction1: Quantity;
  spacing1: Quantity;
  /** Only what the user typed; the shape fills in the rest from spacing 1. */
  spacing2: Quantity | undefined;
  spacing2Mm: number;
}

export class PatternRectTool extends RelationTool {
  readonly id = "patternRect" as const;
  override readonly typed = new PlaceFields(
    [
      { id: "count", kind: "count", rule: RECTANGULAR_COUNT_RULE },
      { id: "spacing", kind: "length", sign: "positive" },
      { id: "angle", kind: "angle", sign: "any" },
      { id: "count2", kind: "count", rule: RECTANGULAR_COUNT_RULE },
      { id: "spacing2", kind: "length", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
    () => patternRoom(this.ctx.view(), this.sources),
  );

  prompt(): PromptId {
    return this.chosen ? "patternRectValues" : "patternRectChoose";
  }

  private base(): P {
    return centreOfSources(this.ctx.view(), this.sources);
  }

  /** The direction the pointer shows, degrees, two decimals. */
  private pointerDirection(): number {
    const at = this.pointerAt();
    if (!at) return 0;
    const v = sub(at, this.base());
    if (Math.hypot(v[0], v[1]) < 1e-6) return 0;
    let a = angleDeg(v);
    const nearest = Math.round(a / 90) * 90;
    if (Math.abs(a - nearest) <= AXIS_SNAP_DEG) a = nearest;
    if (a === -180) a = 180;
    return Math.round(a * 100) / 100 + 0;
  }

  /** What each field last read as, while its text was right: a wrong text is drawn at that value, so the fields do not jump about under the message. */
  private readonly lastRead = new Map<Field, number | Quantity>();

  override reset(): void {
    super.reset();
    this.lastRead.clear();
  }

  protected override dropStep(): void {
    this.lastRead.clear();
  }

  /** The value a field stands for: what its text reads as; the fallback while nothing is typed; the last right reading (else the fallback) while the text is wrong. */
  private held<T extends number | Quantity>(id: Field, read: T | undefined, fallback: T): T {
    if (this.typed.text(id).trim() === "") {
      // Emptied: the field follows its start value again, and a wrong text typed later does not bring back what it read as before.
      this.lastRead.delete(id);
      return fallback;
    }
    if (read !== undefined) {
      this.lastRead.set(id, read);
      return read;
    }
    return (this.lastRead.get(id) as T | undefined) ?? fallback;
  }

  /**
   * What the live fields stand on: the typed values and the pointer. A value that does not read stays at the last value it read as (else its
   * start value: a count 2, a spacing 10 mm, the angle the pointer's direction), so the fields stay on the screen where they were, each with its
   * own text and message, while a value is wrong; only layout() tells whether anything may be shown of the copies or made.
   */
  private shown(): Layout {
    const count1 = this.held("count", this.typed.count("count"), DEFAULT_COUNT);
    const count2 = this.held("count2", this.typed.count("count2"), 1);
    const spacing1 = this.held("spacing", this.typed.value("spacing"), mm(DEFAULT_SPACING_MM));
    const spacing2 = this.typed.text("spacing2").trim() === "" ? undefined : this.held<Quantity>("spacing2", this.typed.value("spacing2"), spacing1);
    const direction1 = this.held("angle", this.typed.value("angle"), deg(this.pointerDirection()));
    return { count1, count2, direction1, spacing1, spacing2, spacing2Mm: (spacing2 ?? spacing1).value };
  }

  /** The pattern the typed values and the pointer make now, or null when a value is wrong (nothing is shown of the copies and nothing is made). */
  private layout(): Layout | null {
    // A wrong text in any field (a count, a spacing, the angle) or counts that give too few or too many places together.
    if (this.typed.countOr("count", DEFAULT_COUNT) === null || this.typed.countOr("count2", 1) === null || this.typed.hasError()) return null;
    return this.shown();
  }

  private transforms(l: Layout) {
    return rectangularInstances({ count1: l.count1, count2: l.count2, direction1: l.direction1.value, spacing1: l.spacing1.value, direction2: l.direction1.value + 90, spacing2: l.spacing2Mm });
  }

  override preview(): SketchPreview | null {
    if (!this.chosen) return null;
    const l = this.layout();
    if (!l || l.count1 * l.count2 < 2) return null;
    return previewCopies(this.ctx.view(), this.sources, this.transforms(l).map((i) => i.transform), false);
  }

  /**
   * The angle the fields of the second direction stand in: the angle that was typed, else 0 degrees. Never the direction of the pointer, so the
   * fields do not run away from a pointer that moves towards them (pattern-fields.ts).
   */
  private frameDeg(): number {
    if (this.typed.text("angle").trim() === "") return 0;
    return (this.typed.value("angle") ?? (this.lastRead.get("angle") as Quantity | undefined))?.value ?? 0;
  }

  override liveFields(): LiveField[] {
    if (!this.chosen) return [];
    // Also while a value is wrong: the fields, the focus and the message stay (the message belongs to the field that holds the wrong text).
    const l = this.shown();
    return rectangularLiveFields({ count1: l.count1, count2: l.count2, direction1Deg: l.direction1.value, spacing1Mm: l.spacing1.value, spacing2Mm: l.spacing2Mm }, this.base(), this.frameDeg());
  }

  /** The value field the pointer is on (or at), or null. */
  private fieldUnder(pointer: Pointer): string | null {
    return this.chosen ? fieldAt(this.liveFields(), pointer.at, this.ctx.pxPerMm()) : null;
  }

  /** While the pointer is on a value field the direction stays what it was: the pointer is going to the field, not showing a direction. */
  override hover(pointer: Pointer): void {
    if (this.cursor && this.fieldUnder(pointer) !== null) return;
    super.hover(pointer);
  }

  /** A click on a value field types into it (the fields take no pointer of their own); it is no click on the sketch. */
  override async down(pointer: Pointer): Promise<void> {
    const field = this.fieldUnder(pointer);
    if (field !== null) {
      this.typed.setText(field as Field, this.typed.text(field as Field));
      return;
    }
    await super.down(pointer);
  }

  override async commitTyped(): Promise<void> {
    if (!this.chosen || !this.typed.hasValues) return;
    await this.make();
  }

  protected async pick(): Promise<void> {
    await this.make();
  }

  private async make(): Promise<void> {
    const l = this.layout();
    if (!l || !this.typed.makesPattern) return;
    // A second count that follows a formula is kept while it is 1: its rows come when it gives more.
    const count2 = this.typed.countInput("count2") ?? 1;
    const rows = typeof count2 !== "number" || count2 > 1;
    const input: PatternShapeInput = {
      kind: "rectangular",
      sources: [...this.sources],
      count1: this.typed.countInput("count") ?? l.count1,
      ...(rows ? { count2 } : {}),
      direction1: l.direction1,
      spacing1: l.spacing1,
      ...(rows && l.spacing2 ? { spacing2: l.spacing2 } : {}),
    };
    await this.applyAndLeave(() => this.ctx.run({ kind: "patternRect" }, () => this.ctx.editor.addShape("pattern", input)));
  }
}

const patternRect: DrawToolModule<"patternRect"> = {
  id: "patternRect",
  glyph: "toolSketchPatternRect",
  draws: true,
  order: 92,
  repeatable: true,
  toolbar: { group: "create", family: "relation" },
  create: (ctx) => new PatternRectTool(ctx),
};

export default patternRect;
