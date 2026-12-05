// The names of the two constraint kinds and of the six constraint tools that come with them, in both languages: the timeline and the
// messages say "Krümmung: Bogen, Spline" and "Polygon: Polygon 1", the toolbar names the tools, and the plan's wording for the UI is
// "Abhängigkeiten", never "Bedingungen".
import { describe, expect, it } from "vitest";
import { catalogues, lookup, makeState } from "../../../app/src/i18n/core.ts";
import type { MessageKey } from "../../../app/src/i18n/types.ts";
import { describeSketchData, constraintLabel } from "../../../app/src/screens/sketch/describe.ts";
import { openWith } from "../model/copy-fixture.ts";

const toolIds = ["tangent", "midpoint", "concentric", "collinear", "symmetric", "curvature"];

describe("the names of the constraint kinds and tools", () => {
  it("name curvature and polygon in the timeline, in both languages", () => {
    expect(lookup(catalogues.de, "main.timeline.constraints.curvature")).toBe("Krümmung");
    expect(lookup(catalogues.en, "main.timeline.constraints.curvature")).toBe("Curvature");
    expect(lookup(catalogues.de, "main.timeline.constraints.polygon")).toBe("Polygon");
    expect(lookup(catalogues.en, "main.timeline.constraints.polygon")).toBe("Polygon");
  });

  it("name the six tools that come after the eight, in both languages", () => {
    const names = (language: "de" | "en") => toolIds.map((id) => lookup(catalogues[language], `sketch.tools.${id}` as MessageKey));
    expect(names("de")).toEqual(["Tangential", "Mittelpunkt", "Konzentrisch", "Kollinear", "Symmetrie", "Krümmung"]);
    expect(names("en")).toEqual(["Tangent", "Midpoint", "Concentric", "Collinear", "Symmetry", "Curvature"]);
  });

  it("never say Bedingung(en) for a constraint", () => {
    const keys = [...toolIds.map((id) => `sketch.tools.${id}`), "main.timeline.constraints.curvature", "main.timeline.constraints.polygon"];
    for (const key of keys) expect(lookup(catalogues.de, key as MessageKey)).not.toMatch(/bedingung/i);
    for (const code of ["curvatureNoJoint", "curvatureNoEnds", "curvatureTwoLines", "curvatureLineCurved", "curvatureSelf", "polygonChain", "polygonCircle"]) {
      expect(lookup(catalogues.de, `sketch.reject.invalidCode.${code}` as MessageKey)).not.toMatch(/bedingung/i);
    }
  });
});

describe("the words of a constraint", () => {
  const de = makeState("de").t;
  const en = makeState("en").t;

  it("a polygon names its shape once, not its sides", async () => {
    const s = await openWith({ points: [], lines: [], circles: [], constraints: [] });
    await s.editor.addShape("polygon", { mode: "inner", sides: 6, center: { x: 0, y: 0 }, diameter: { value: 40, unit: "mm" } });
    const sketch = s.now();
    const bundle = sketch.constraints.find((c) => c.kind === "polygon")!;
    expect(bundle.refs).toHaveLength(7);
    expect(constraintLabel(de, describeSketchData(sketch), bundle.kind, bundle.refs)).toBe("Polygon: Polygon 1");
    expect(constraintLabel(en, describeSketchData(sketch), bundle.kind, bundle.refs)).toBe("Polygon: Polygon 1");
  });

  it("a polygon of lines of no shape tells each kind word once", async () => {
    const s = await openWith({ points: [], lines: [], circles: [], constraints: [] });
    await s.editor.addShape("polygon", { mode: "inner", sides: 4, center: { x: 0, y: 0 }, diameter: { value: 40, unit: "mm" } });
    const sketch = s.now();
    const bundle = sketch.constraints.find((c) => c.kind === "polygon")!;
    // The same sketch without its steps: no shape owns anything, the names are the bare kind words.
    const bare = describeSketchData({ ...sketch, steps: [] });
    expect(constraintLabel(de, bare, bundle.kind, bundle.refs)).toBe("Polygon: Kreis, Linie");
    expect(constraintLabel(en, bare, bundle.kind, bundle.refs)).toBe("Polygon: Circle, Line");
  });

  it("curvature names the two curves", () => {
    const sketch = describeSketchData({
      points: [],
      lines: [],
      circles: [],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }],
      splines: [{ id: "n1", degree: 3, poles: ["p3", "p4", "p5", "p6"], knots: [0, 1], mults: [4, 4], construction: false }],
      constraints: [],
    });
    expect(constraintLabel(de, sketch, "curvature", ["r1", "n1"])).toBe("Krümmung: Bogen, Spline");
    expect(constraintLabel(en, sketch, "curvature", ["r1", "n1"])).toBe("Curvature: Arc, Spline");
  });
});
