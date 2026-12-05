// The pieces of texts a package brings are put into three namespaces of the catalogue: sketch.* (de/sketch/<name>.ts), main.* (de/main/<name>.ts)
// and commands.* (de/commands/<name>.ts), by the same rule: groups merge, a key set twice throws and names the file (core.ts, mergeTexts). The seam
// of the modifying tools brings its own texts as one piece of sketch.*: the offset dimension, the names of the new steps, the elliptical arc.
import { describe, expect, it } from "vitest";
import { catalogues, lookup, makeState, mergeTexts } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { elementWord, problemText } from "../../../app/src/model/texts.ts";

describe("mergeTexts", () => {
  const core = { toolbar: { groupModify: "Ändern" }, timeline: { constraints: { fix: "Fixiert" } } };

  it.each(["main", "commands", "sketch"])("puts the pieces into %s next to the core texts, groups merged, the core object untouched", (root) => {
    const merged = mergeTexts(root, core, {
      [`./de/${root}/parameters.ts`]: { parameters: { title: "Parameter" }, toolbar: { fnParameters: "Parameter ändern" } },
      [`./de/${root}/zeta.ts`]: { toolbar: { zeta: "Z" } },
    });
    expect(merged).toEqual({
      toolbar: { groupModify: "Ändern", fnParameters: "Parameter ändern", zeta: "Z" },
      timeline: { constraints: { fix: "Fixiert" } },
      parameters: { title: "Parameter" },
    });
    expect(core.toolbar).toEqual({ groupModify: "Ändern" });
  });

  it("gives the same result whatever order the files were found in", () => {
    const a = { "./x/a.ts": { a: { x: "A" } }, "./x/b.ts": { b: { x: "B" } } };
    const b = { "./x/b.ts": { b: { x: "B" } }, "./x/a.ts": { a: { x: "A" } } };
    expect(JSON.stringify(mergeTexts("main", core, a))).toBe(JSON.stringify(mergeTexts("main", core, b)));
  });

  it("is the core texts unchanged when no file brings anything", () => {
    expect(mergeTexts("commands", core, {})).toEqual(core);
  });

  it("refuses a text set twice (by a piece and the core, or by two pieces), naming the namespace, the file and the key", () => {
    expect(() => mergeTexts("main", core, { "./de/main/a.ts": { toolbar: { groupModify: "Anders" } } })).toThrow(
      "./de/main/a.ts sets the text main.toolbar.groupModify, which is set already (by another file or the core texts).",
    );
    expect(() => mergeTexts("commands", core, { "./a.ts": { sketch: { trim: { modify: "1" } } }, "./b.ts": { sketch: { trim: { modify: "2" } } } })).toThrow(
      "./b.ts sets the text commands.sketch.trim.modify",
    );
  });

  it("refuses a group where the other side has a text, something that is no text, and a piece that is no object of texts", () => {
    expect(() => mergeTexts("main", core, { "./a.ts": { toolbar: { groupModify: { x: "y" } } } })).toThrow("sets main.toolbar.groupModify as a group of texts, but it is a text already");
    expect(() => mergeTexts("main", core, { "./a.ts": { toolbar: { n: 3 } } })).toThrow("sets main.toolbar.n to something that is no text and no group of texts");
    expect(() => mergeTexts("commands", core, { "./a.ts": "text" })).toThrow("./a.ts does not default-export an object of texts");
  });
});

describe("the catalogues with the namespaces main and commands", () => {
  it("keep the core texts of both while no package has brought a piece", () => {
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
