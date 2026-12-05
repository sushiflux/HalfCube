// A line of text: the letters of Geist or Geist Mono at a weight, as closed curves stored in the sketch (SketchText). The outlines are made
// once, here, from the shipped font (fonts/outline.ts) and stored fixed in the text frame: the document shows the same letters on every
// computer, and only the anchor (start of the baseline) and the direction point (its end) are unknowns of the solver, so the text can be moved
// and turned but not stretched. The outlines take part in the sketch's areas like any closed curve; the engine reads them by the nonzero rule.
//
// The height is the height of the capital letters, a plain length in mm. A formula is refused: the stored outlines would not follow a
// parameter that changes later, and a height that says one thing while the letters show another is worse than no formula.
import { failParams } from "../../commands/registry.ts";
import { boolean, number, object, oneOf, optional, point, quantity, string } from "../../commands/params.ts";
import type { Quantity } from "../../document/types.ts";
// Importing the loader starts reading the two font files at program start, so a script that adds a text finds them in.
import "../../fonts/load.ts";
import { OutlineError, textOutline, TEXT_FONTS, WEIGHT_DEFAULT, WEIGHT_MAX, WEIGHT_MIN, type TextFont } from "../../fonts/outline.ts";
import type { PointInput } from "../editors.ts";
import { defineShapeCommand, Invalid, type ShapeModule } from "../sketch-shape.ts";

export interface TextShapeInput {
  /** The start of the baseline: a new point, an existing one, or a point on a curve. */
  anchor: PointInput;
  /** The direction of the baseline in degrees, counter-clockwise from the sketch's u axis. Default 0 (to the right). */
  angle?: number;
  text: string;
  font: TextFont;
  /** 100 to 900, a whole number. */
  weight: number;
  /** The height of the capital letters: a length in mm without a formula. */
  height: Quantity;
  construction?: boolean;
}

declare module "../sketch-shape.ts" {
  interface ShapeInputs {
    text: TextShapeInput;
  }
}

/** The height a text starts at when nothing says otherwise: 10 mm like every length of a function. */
const DEFAULT_HEIGHT: Quantity = { value: 10, unit: "mm" };

const text: ShapeModule<"text"> = {
  id: "text",
  step: "text",
  build(draft, input) {
    const { anchor, text: line, font, weight, height, construction = false } = input;
    const angle = input.angle ?? 0;
    if (height.unit !== "mm") throw new Invalid("The height of a text must be a length in mm.");
    if (height.expression !== undefined) throw new Invalid("The height of a text is a plain length: a formula would not resize the stored letters.");
    if (!Number.isFinite(angle)) throw new Invalid("The direction of a text must be a finite angle in degrees.");
    let outline;
    try {
      outline = textOutline({ text: line, font, weight, height: height.value });
    } catch (e) {
      if (e instanceof OutlineError) throw new Invalid(e.message, "textOutline");
      throw e;
    }
    const start = draft.point(anchor);
    const at = draft.position(start);
    const rad = (angle * Math.PI) / 180;
    // The end of the baseline: the anchor plus the advance along the direction. The engine keeps this distance, whatever happens to the points.
    const end = draft.newPoint(at.x + outline.advance * Math.cos(rad), at.y + outline.advance * Math.sin(rad));
    draft.text(
      { text: line, font, weight, height: { value: height.value, unit: "mm" }, anchor: start, direction: end, advance: outline.advance, contours: outline.contours },
      { construction },
    );
  },
  command: defineShapeCommand({
    params: object(
      {
        text: string({ minLength: 1, description: "The line of text, without a line break. Every character needs a glyph in the font." }),
        anchor: point({ description: "The start of the baseline (the lower left corner of the first letter's box for text that runs to the right)." }),
        font: optional(oneOf(TEXT_FONTS, { description: "Geist (default) or Geist Mono." })),
        weight: optional(number({ integer: true, min: WEIGHT_MIN, max: WEIGHT_MAX, description: `The weight of the font, ${WEIGHT_MIN} to ${WEIGHT_MAX}; default ${WEIGHT_DEFAULT}.` })),
        height: optional(quantity("length", { sign: "positive", description: "The height of the capital letters; default 10 mm. A plain length, no formula." })),
        angle: optional(number({ min: -360, max: 360, description: "The direction of the baseline in degrees counter-clockwise from the sketch's u axis; default 0." })),
        construction: optional(boolean({ description: "A construction text belongs to no area." })),
      },
      { description: "A line of text as closed curves of the sketch." },
    ),
    input(p) {
      const height = p.height ?? DEFAULT_HEIGHT;
      if (height.expression !== undefined) {
        failParams([{ path: "height", message: "The height of a text must be a plain length; a formula would not resize the stored letters.", code: "formula" }]);
      }
      return {
        anchor: p.anchor,
        text: p.text,
        font: p.font ?? "Geist",
        weight: p.weight ?? WEIGHT_DEFAULT,
        height,
        ...(p.angle !== undefined ? { angle: p.angle } : {}),
        ...(p.construction !== undefined ? { construction: p.construction } : {}),
      };
    },
  }),
};

export default text;
