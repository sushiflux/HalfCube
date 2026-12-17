// The circular pattern tool: choose what to copy (select it first, or click it after starting the tool and click empty space), click
// the centre (an existing point, the origin or a free point), then the rubber band shows the copies turned about it. A click or Enter
// makes the pattern. Typed: the count (a whole number from 2 to 500, starts at 2; a field of its own kind without a unit) and the total angle
// (starts at 360 deg; a full circle spreads the copies evenly round, any smaller angle puts the last copy at that angle). The angle may be a formula;
// the count may not.
import { deg } from "../../../document/index.ts";
import type { Quantity } from "../../../document/types.ts";
import { patternRoom } from "../../../model/pattern-values.ts";
import { circularInstances } from "../../../model/sketch-relations.ts";
import type { PatternShapeInput } from "../../../model/sketch-shapes/pattern.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { CircularFields, circularLiveFields, fieldAt, type CircularField } from "../pattern-fields.ts";
import { CIRCULAR_COUNT_RULE, centreOfSources, DEFAULT_COUNT, previewCopies, RelationTool } from "../relation-tool.ts";
import { anchorOf, type Anchor } from "../snap.ts";
import type { DrawToolModule, LiveField, Pointer, PromptId } from "../tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    patternCirc: true;
  }
  interface DrawPromptIds {
    patternCircChoose: true;
    patternCircCentre: true;
    patternCircValues: true;
  }
}

type Field = CircularField;

interface Layout {
  count: number;
  angle: Quantity;
}

export class PatternCircTool extends RelationTool {
  readonly id = "patternCirc" as const;
  override readonly typed = new CircularFields(
    [
      { id: "count", kind: "count", rule: CIRCULAR_COUNT_RULE, formulaMin: 1 },
      { id: "angle", kind: "angle", sign: "positive" },
    ],
    () => this.ctx.settings?.(),
    () => this.ctx.scope?.(),
    () => patternRoom(this.ctx.view(), this.sources),
  );
  private centre: Anchor | null = null;

  prompt(): PromptId {
    if (!this.chosen) return "patternCircChoose";
    return this.centre ? "patternCircValues" : "patternCircCentre";
  }

  override inProgress(): boolean {
    return super.inProgress() || this.centre !== null;
  }

  protected override stepOpen(): boolean {
    return this.centre !== null;
  }

  protected override dropStep(): void {
    this.centre = null;
    this.lastRead.clear();
  }

  private static readonly FULL_TURN = deg(360);

  /** What the count and the angle last read as, while their text was right (a wrong text is drawn at that value, so the fields stay where they were). */
  private readonly lastRead = new Map<Field, number | Quantity>();

  override reset(): void {
    super.reset();
    this.centre = null;
    this.lastRead.clear();
  }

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
   * What the live fields stand on: a value that does not read (or an angle outside 0 to 360) stays at the last value it read as, else at its
   * start value, so the fields stay on the screen where they were, with their own text and message, while a value is wrong; only layout()
   * tells whether anything may be made.
   */
  private shown(): Layout {
    const count = this.held("count", this.typed.count("count"), DEFAULT_COUNT);
    const typed = this.typed.value("angle");
    const angle = this.held("angle", typed && typed.value > 0 && typed.value <= 360 ? typed : undefined, PatternCircTool.FULL_TURN);
    return { count, angle };
  }

  private layout(): Layout | null {
    if (this.typed.countOr("count", DEFAULT_COUNT) === null || this.typed.parse("angle")?.ok === false) return null;
    const angle = this.typed.value("angle") ?? PatternCircTool.FULL_TURN;
    return angle.value > 0 && angle.value <= 360 ? this.shown() : null;
  }

  override preview(): SketchPreview | null {
    if (!this.chosen) return null;
    const view = this.ctx.view();
    if (!this.centre) {
      const at = this.pointerAt();
      return at ? { points: [[at[0], at[1]]] } : null;
    }
    const l = this.layout();
    const c: [number, number] = [this.centre.at[0], this.centre.at[1]];
    if (!l) return { points: [c] };
    const copies = previewCopies(view, this.sources, circularInstances(l.count, l.angle.value, this.centre.at).map((i) => i.transform), false);
    return { ...copies, points: [...(copies.points ?? []), c] };
  }

  override liveFields(): LiveField[] {
    if (!this.chosen || !this.centre) return [];
    // Also while a value is wrong: the fields, the focus and the message stay (the message belongs to the field that holds the wrong text).
    const l = this.shown();
    return circularLiveFields(l.count, l.angle.value, this.centre.at, centreOfSources(this.ctx.view(), this.sources), this.ctx.pxPerMm());
  }

  /** The value field the pointer is on (or at), or null. */
  private fieldUnder(pointer: Pointer): string | null {
    return this.chosen && this.centre ? fieldAt(this.liveFields(), pointer.at, this.ctx.pxPerMm()) : null;
  }

  /** A click on a value field types into it (the fields take no pointer of their own); it is no click on the sketch, as with the rectangular pattern. */
  override async down(pointer: Pointer): Promise<void> {
    const field = this.fieldUnder(pointer);
    if (field !== null) {
      this.typed.setText(field as Field, this.typed.text(field as Field));
      return;
    }
    await super.down(pointer);
  }

  override async commitTyped(): Promise<void> {
    if (!this.chosen || !this.centre || !this.typed.hasValues) return;
    await this.make();
  }

  protected async pick(pointer: Pointer): Promise<void> {
    if (!this.centre) {
      this.centre = anchorOf(pointer, this.ctx.view());
      return;
    }
    await this.make();
  }

  private async make(): Promise<void> {
    const l = this.layout();
    const centre = this.centre;
    if (!l || !centre) return;
    const input: PatternShapeInput = { kind: "circular", sources: [...this.sources], count1: this.typed.countInput("count") ?? l.count, center: centre.input, angle: l.angle };
    await this.applyAndLeave(() => this.ctx.run({ kind: "patternCirc" }, () => this.ctx.editor.addShape("pattern", input)));
  }
}

const patternCirc: DrawToolModule<"patternCirc"> = {
  id: "patternCirc",
  glyph: "toolSketchPatternCirc",
  draws: true,
  order: 93,
  repeatable: true,
  toolbar: { group: "create", family: "relation" },
  create: (ctx) => new PatternCircTool(ctx),
};

export default patternCirc;
