// English texts of the text tool (typed against de/sketch/text.ts).
import type { SketchTexts } from "../../types.ts";

const texts: SketchTexts<"text"> = {
  tools: {
    text: "Text",
  },
  prompt: {
    textPlace: "Text: place the start of the baseline. Dragging sets the direction.",
    textForm: "Type the text and press Enter. A click in the sketch places it again, Esc discards it.",
  },
  reject: {
    textTitle: "Text not applied",
    textLead: "The text was not applied, the sketch stays unchanged.",
  },
  text: {
    title: "Insert text",
    dialogLabel: "Insert text into the sketch",
    close: "Close the “Text” window",
    text: "Text",
    textLabel: "The text of the sketch, one line",
    textPlaceholder: "Type the text",
    font: "Font",
    fontLabel: "Font of the text",
    weight: "Font weight",
    weightLabel: "Font weight, whole number from 100 to 900",
    height: "Text height",
    heightLabel: "Height of the capital letters (unit: {unit})",
    heightTip: "The height of the capital letters. Lower-case letters and descenders follow it.",
    hint: "Width {width}. A click in the sketch places the text again, dragging turns it.",
    problem: {
      weightEmpty: "Enter the font weight, a whole number from {min} to {max}.",
      weightInteger: "“{text}” is not a font weight. A whole number from {min} to {max} is allowed.",
      weightRange: "The font weight {weight} is outside {min} to {max}.",
      heightEmpty: "Enter the height of the capital letters.",
      heightZero: "The height must not be 0. It is the height of the capital letters.",
      heightNotPositive: "The height must be greater than 0.",
      emptyText: "Enter the text.",
      lineBreak: "A text is a single line. Line breaks are not possible.",
      noOutline: "The text holds only spaces. It needs at least one visible character.",
      quotedChar: "“{char}”",
      missingGlyphOne: "The font {font} has no glyph for {chars}. Remove it or choose another font.",
      missingGlyphMany: "The font {font} has no glyphs for {chars}. Remove them or choose another font.",
      tooWide: "The text would be {width} long. The model allows at most {allowed}. Shorten the text or reduce the height.",
      tooManyOutlines: "The text has too many outlines: with it the sketch would have {count} points, curves and outline segments, {allowed} are allowed. Shorten the text.",
      fontsLoading: "The fonts are loading …",
      fontsFailed: "The fonts could not be loaded: {message}",
      refused: "The text is not possible: {message}",
    },
  },
};

export default texts;
