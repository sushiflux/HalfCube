// The text tool: one click sets the start of the baseline (press, drag and release also sets its direction), and a dialog opens next to the
// view to type the text and choose font, weight and height. The letters show as outlines in the sketch while the user types; OK (or Enter)
// makes the text, Esc or the right mouse button throws it away. A click in the sketch while the dialog is open places the text again, with
// what was typed kept.
//
// The tool owns the state of the dialog (what is typed, where the text is placed); the dialog itself is TextDialog.tsx, a React view on
// this class, and everything it checks is text-form.ts (pure). The shape that makes the text is model/sketch-shapes/text.ts.
import { flattenContour } from "../../../fonts/flatten.ts";
import { retryTextFonts, textFontState } from "../../../fonts/load.ts";
import { isFontLoaded, type TextFont } from "../../../fonts/outline.ts";
import type { SketchPreview } from "../../../viewport/sketch/types.ts";
import { angleDeg, sub } from "../geometry.ts";
import { anchorOf, inferDirection, type Anchor } from "../snap.ts";
import { BaseTool, type CursorSpot, type DrawToolModule, type Pointer, type PromptId } from "../tool.ts";
import { checkText, startForm, type TextFormLocale, type TextFormValues, type TextTouched, type TextVerdict } from "../text-form.ts";
import { DRAG_DRAW_PX } from "../two-point-tool.ts";

declare module "../tool.ts" {
  interface DrawToolIds {
    text: true;
  }
  interface DrawPromptIds {
    textPlace: true;
    textForm: true;
  }
}

/** How many pieces a curve of the outline is cut into for the rubber band. */
const PREVIEW_STEPS = 6;

export class TextTool extends BaseTool {
  readonly id = "text" as const;
  private anchor: Anchor | null = null;
  /** The direction of the baseline in degrees counter-clockwise from the sketch's u axis. */
  private angle = 0;
  private pressed: { x: number; y: number } | null = null;
  private cursor: Pointer | null = null;
  private values: TextFormValues = startForm();
  private touchedText = false;
  private busy = false;
  private locale: TextFormLocale = { decimalComma: false };
  /** The verdict for the sketch as it was (the view object changes with every edit) and the values as they were. */
  private cached: { view: unknown; key: string; verdict: TextVerdict } | null = null;

  constructor(ctx: ConstructorParameters<typeof BaseTool>[0]) {
    super(ctx);
    // The fonts are read at program start already (fonts/load.ts); a first try that failed is made again when the tool is chosen.
    if (textFontState().state === "failed") void retryTextFonts().catch(() => undefined);
  }

  // ------------------------------------------------------------------------------------------------ the tool

  /** The dialog is open: the start of the baseline is set. */
  inProgress(): boolean {
    return this.anchor !== null;
  }

  prompt(): PromptId {
    return this.anchor ? "textForm" : "textPlace";
  }

  reset(): void {
    this.anchor = null;
    this.angle = 0;
    this.pressed = null;
    this.values = startForm();
    this.touchedText = false;
    this.cached = null;
  }

  override hover(pointer: Pointer): void {
    this.cursor = pointer;
    // While the button is down after the first press the baseline follows the pointer (a drag sets the direction).
    if (this.anchor && this.pressed) this.turnTowards(pointer);
  }

  override cursorAt(): CursorSpot | null {
    if (!this.cursor) return null;
    const anchor = anchorOf(this.cursor, this.ctx.view());
    return { at: anchor.at, snapped: anchor.kind !== "free" };
  }

  override down(pointer: Pointer): Promise<void> {
    if (this.busy) return Promise.resolve();
    this.cursor = pointer;
    this.anchor = anchorOf(pointer, this.ctx.view());
    this.angle = 0;
    this.pressed = { x: pointer.x, y: pointer.y };
    return Promise.resolve();
  }

  override up(pointer: Pointer): Promise<void> {
    // The direction was set while the pointer moved (hover); the release only ends the gesture, and sets it once more for a release
    // that came without a move in between.
    if (this.pressed && this.anchor && !this.busy) this.turnTowards(pointer);
    this.pressed = null;
    return Promise.resolve();
  }

  /** The baseline points at the pointer; close to the horizontal or vertical it is exactly that (the same tolerance as a line). */
  private turnTowards(pointer: Pointer): void {
    const anchor = this.anchor;
    const pressed = this.pressed;
    if (!anchor || !pressed || Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) < DRAG_DRAW_PX) return;
    const end = inferDirection(anchor.at, pointer.at, this.ctx.pxPerMm()).end;
    const d = sub(end, anchor.at);
    if (d[0] !== 0 || d[1] !== 0) this.angle = angleDeg(d);
  }

  // ------------------------------------------------------------------------------------------------ the dialog's side

  get form(): Readonly<TextFormValues> {
    return this.values;
  }

  get touched(): Readonly<TextTouched> {
    return { text: this.touchedText };
  }

  /** The text is being made (OK was pressed and the editor has not answered yet). */
  get confirming(): boolean {
    return this.busy;
  }

  /** The direction of the baseline in degrees (0: to the right). */
  get direction(): number {
    return this.angle;
  }

  /** The document unit and the decimal separator the height field is read with; the dialog tells them at every render. */
  setLocale(locale: TextFormLocale): void {
    if (locale.decimalComma !== this.locale.decimalComma || locale.settings !== this.locale.settings) {
      this.locale = locale;
      this.cached = null;
    }
  }

  setText(text: string): void {
    this.values = { ...this.values, text };
    this.touchedText = true;
  }

  setFont(font: TextFont): void {
    this.values = { ...this.values, font };
  }

  setWeight(weight: string): void {
    this.values = { ...this.values, weight };
  }

  setHeight(height: string): void {
    this.values = { ...this.values, height };
  }

  /** What the values come to now: the outlines, or the one problem to tell. Cached until something it depends on changes. */
  verdict(): TextVerdict {
    const view = this.ctx.view();
    const font = textFontState();
    const key = JSON.stringify([this.values, this.touchedText, this.locale.decimalComma, this.locale.settings?.lengthUnit, isFontLoaded("Geist"), isFontLoaded("Geist Mono"), font.state, this.anchor?.at]);
    if (this.cached?.view === view && this.cached.key === key) return this.cached.verdict;
    const verdict = checkText({
      form: this.values,
      touched: { text: this.touchedText },
      locale: this.locale,
      fontsFailed: font.state === "failed" ? font.message : undefined,
      view,
      at: this.anchor?.at,
    });
    this.cached = { view, key, verdict };
    return verdict;
  }

  /** OK: makes the text where the baseline starts. A refusal of the sketch leaves the dialog open with everything typed. */
  async confirm(): Promise<void> {
    const anchor = this.anchor;
    if (!anchor || this.busy || this.ctx.editor.grouping) return;
    const verdict = this.verdict();
    if (!verdict.ok) return;
    this.busy = true;
    try {
      const outcome = await this.ctx.run({ kind: "text" }, () =>
        this.ctx.editor.addShape("text", { anchor: anchor.input, angle: this.angle, text: verdict.text, font: verdict.font, weight: verdict.weight, height: verdict.height }),
      );
      if (outcome.ok) {
        this.reset();
        this.ctx.done();
      }
    } finally {
      this.busy = false;
    }
  }

  /** Esc, the close button and Cancel: the text is thrown away, the tool stays. */
  cancel(): void {
    this.reset();
  }

  // ------------------------------------------------------------------------------------------------ what the view shows

  override preview(): SketchPreview | null {
    const anchor = this.anchor;
    if (!anchor) return null;
    const at: [number, number] = [anchor.at[0], anchor.at[1]];
    const hints: NonNullable<SketchPreview["hints"]> = [];
    if (anchor.kind === "origin" || anchor.kind === "point") hints.push({ kind: "coincident", at });
    else if (anchor.kind === "curve") hints.push({ kind: "onCurve", at });
    const verdict = this.verdict();
    if (!verdict.ok) return { points: [at], hints };
    const rad = (this.angle * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    // The text frame to the sketch: x along the baseline from the anchor, y across it (to its left).
    const place = ([x, y]: [number, number]): [number, number] => [at[0] + x * c - y * s, at[1] + x * s + y * c];
    return {
      points: [at],
      hints,
      polylines: verdict.outline.contours.map((contour) => ({ points: flattenContour(contour.path, PREVIEW_STEPS).map(place), closed: true })),
      guides: [{ a: at, b: place([verdict.outline.advance, 0]) }],
    };
  }
}

const text: DrawToolModule<"text"> = {
  id: "text",
  glyph: "toolText",
  draws: true,
  order: 80,
  repeatable: true,
  toolbar: { group: "create", family: "mark" },
  create: (ctx) => new TextTool(ctx),
};

export default text;
