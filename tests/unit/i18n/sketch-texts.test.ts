// The texts of the sketch tools and shapes: pieces in i18n/<language>/sketch/<name>.ts are put into sketch.* of the catalogue next to the core
// texts (core.ts, mergeSketchTexts); and the texts the new kinds of the protocol need are there in both languages.
import { describe, expect, it } from "vitest";
import { shapeKinds } from "../../../app/src/document/shape-names.ts";
import type { ConstraintKind, DimensionKind } from "../../../app/src/document/types.ts";
import { catalogues, lookup, mergeSketchTexts } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { constraintGlyph } from "../../../app/src/steps/sketch/sub-steps.ts";

describe("mergeSketchTexts", () => {
  const core = { tools: { line: "Linie" }, prompt: { select: "Wähle." }, shape: { line: "Linie {n}" } };

  it("puts the pieces into the namespace next to the core texts, groups merged, without changing the core object", () => {
    const merged = mergeSketchTexts(core, {
      "./de/sketch/draw-arcs.ts": { tools: { arc3p: "Bogen" }, prompt: { arcStart: "Start." } },
      "./de/sketch/text.ts": { tools: { text: "Text" }, typed: { size: "Größe" } },
    });
    expect(merged).toEqual({
      tools: { line: "Linie", arc3p: "Bogen", text: "Text" },
      prompt: { select: "Wähle.", arcStart: "Start." },
      shape: { line: "Linie {n}" },
      typed: { size: "Größe" },
    });
    expect(core.tools).toEqual({ line: "Linie" });
  });

  it("gives the same result whatever order the files were found in", () => {
    const a = { "./x/a.ts": { tools: { a: "A" } }, "./x/b.ts": { tools: { b: "B" } } };
    const b = { "./x/b.ts": { tools: { b: "B" } }, "./x/a.ts": { tools: { a: "A" } } };
    expect(JSON.stringify(mergeSketchTexts(core, a))).toBe(JSON.stringify(mergeSketchTexts(core, b)));
  });

  it("is the core texts unchanged when no file brings anything", () => {
    expect(mergeSketchTexts(core, {})).toEqual(core);
  });

  it("refuses a text that a piece and the core texts both set, naming the file and the key", () => {
    expect(() => mergeSketchTexts(core, { "./de/sketch/a.ts": { tools: { line: "Strecke" } } })).toThrow("./de/sketch/a.ts sets the text sketch.tools.line, which is set already");
  });

  it("refuses a text that two pieces both set", () => {
    expect(() => mergeSketchTexts(core, { "./a.ts": { tools: { arc: "1" } }, "./b.ts": { tools: { arc: "2" } } })).toThrow("./b.ts sets the text sketch.tools.arc");
  });

  it("refuses a group where the other side has a text, and a piece that is no object of texts", () => {
    expect(() => mergeSketchTexts(core, { "./a.ts": { tools: { line: { x: "y" } } } })).toThrow("sets sketch.tools.line as a group of texts, but it is a text already");
    expect(() => mergeSketchTexts(core, { "./a.ts": "text" })).toThrow("./a.ts does not default-export an object of texts");
    expect(() => mergeSketchTexts(core, { "./a.ts": { tools: { n: 3 } } })).toThrow("sets sketch.tools.n to something that is no text and no group of texts");
  });
});

describe("the catalogues", () => {
  it("have the sketch texts of the core, with no piece yet (the folders of the pieces are empty until the tool packages come)", () => {
    expect(lookup(catalogues.de, "sketch.tools.line")).toBe("Linie");
    expect(lookup(catalogues.en, "sketch.tools.line")).toBe("Line");
  });
});

describe("the texts of the new kinds", () => {
  const dimensionKinds = ["distance", "distanceX", "distanceY", "angle", "diameter", "radius", "arcLength", "majorRadius", "minorRadius", "offset"] as const satisfies readonly DimensionKind[];
  // Fails to compile when the protocol gains a dimension kind this list does not name.
  true satisfies [DimensionKind] extends [(typeof dimensionKinds)[number]] ? true : never;
  const constraintKinds = Object.keys(constraintGlyph) as ConstraintKind[];

  it("name every kind of dimension, in both languages", () => {
    for (const kind of dimensionKinds) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `sketch.dim.${kind}` as MessageKey), `${language} ${kind}`).not.toBe("");
    }
    expect(lookup(catalogues.de, "sketch.dim.arcLength")).toBe("Bogenlänge");
    expect(lookup(catalogues.en, "sketch.dim.majorRadius")).toBe("Major radius");
  });

  it("name every kind of constraint the timeline can show, in both languages", () => {
    expect(constraintKinds).toHaveLength(15);
    for (const kind of constraintKinds) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `main.timeline.constraints.${kind}` as MessageKey), `${language} ${kind}`).not.toBe("");
    }
  });

  it("name every kind of shape with its number, in both languages", () => {
    for (const kind of shapeKinds) {
      for (const language of ["de", "en"] as const) {
        const text = lookup(catalogues[language], `sketch.shape.${kind}` as MessageKey);
        expect(text, `${language} ${kind}`).toContain("{n}");
      }
    }
  });

  it("name every kind of element an id letter stands for", () => {
    for (const key of ["point", "line", "circle", "arc", "ellipse", "ellipseArc", "spline", "conic", "text", "pattern", "constraint", "dimension", "step", "unknown"]) {
      for (const language of ["de", "en"] as const) expect(lookup(catalogues[language], `sketch.element.${key}` as MessageKey), `${language} ${key}`).not.toBe("");
    }
  });
});
