// Texts that stand in one group of the catalogue and come from several tools: the constraints of the timeline, the titles of the commands, and the words
// of the modifying sketch tools (the offset dimension, the names of the new steps, the elliptical arc).
import { describe, expect, it } from "vitest";
import { catalogues, lookup, makeState } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { elementWord, problemText } from "../../../app/src/model/texts.ts";

describe("the catalogues with the namespaces main and commands", () => {
  it("have the texts of both", () => {
    expect(lookup(catalogues.de, "main.timeline.constraints.fix")).not.toBe("");
    expect(lookup(catalogues.en, "commands.sketch.arc.add")).not.toBe("");
    expect(lookup(catalogues.de, "commands.sketch.arc.add")).toBe("Bogen zeichnen");
  });
});

describe("the texts of the seam of the modifying tools", () => {
  const SHAPES = ["trim", "extend", "break", "fillet", "chamfer", "blend", "offset", "copy", "ellipseArc"];

  it("name the offset dimension, the new steps and the elliptical arc in both languages", () => {
    expect(lookup(catalogues.de, "sketch.dim.offset")).toBe("Versatz");
    expect(lookup(catalogues.en, "sketch.dim.offset")).toBe("Offset");
    for (const kind of SHAPES) {
      for (const language of ["de", "en"] as const) {
        const text = lookup(catalogues[language], `sketch.shape.${kind}` as MessageKey);
        expect(text, `${language} ${kind}`).toContain("{n}");
      }
    }
    expect(lookup(catalogues.de, "sketch.shape.fillet")).toBe("Abrundung {n}");
    expect(lookup(catalogues.en, "sketch.shape.ellipseArc")).toBe("Elliptical arc {n}");
  });

  it("do not disturb the texts of the shapes", () => {
    expect(lookup(catalogues.de, "sketch.shape.rectangle")).toBe("Rechteck {n}");
    expect(lookup(catalogues.en, "sketch.shape.ellipse")).toBe("Ellipse {n}");
  });

  it("say what an id with the letter u is", () => {
    expect(elementWord(makeState("de").t, "u12")).toBe("Ellipsenbogen");
    expect(elementWord(makeState("en").t, "u12")).toBe("Elliptical arc");
    expect(elementWord(makeState("de").t, "e12")).toBe("Ellipse");
  });

  it("word the two new problems of sketch.curveOps, the offset with its numbers as lengths of the document", () => {
    const offsetTooLarge = { code: "offset_too_large" as const, message: "x", values: { distance: 8, minRadius: 5 } };
    expect(problemText(makeState("de").t, offsetTooLarge)).toBe(
      "Der Versatz von 8 mm ist zu groß: Auf dieser Seite hat die Kurve höchstens einen Krümmungsradius von 5 mm. Wähle einen kleineren Abstand.",
    );
    expect(problemText(makeState("en").t, offsetTooLarge)).toBe(
      "The offset of 8 mm is too large: on this side the curve bends with a radius of at most 5 mm. Choose a smaller distance.",
    );
    expect(problemText(makeState("de").t, { code: "curve_not_found", message: "x" })).toBe("Die Kurve gibt es in der Skizze nicht (mehr).");
    expect(problemText(makeState("en").t, { code: "curve_not_found", message: "x" })).toBe("The curve is not in the sketch (any more).");
  });
});
