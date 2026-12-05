// The inner steps of a sketch in the timeline for the new kinds of shape: one entry per step, with the numbered name and the symbol of the
// tool that draws it (one table, steps/sketch/sub-steps.ts), and the symbols of the new constraint kinds.
import { describe, expect, it } from "vitest";
import { shapeKinds } from "../../../app/src/document/shape-names.ts";
import type { SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import { glyphData } from "../../../app/src/ui/glyph-data.ts";
import { constraintGlyph, sketchSubSteps } from "../../../app/src/steps/sketch/sub-steps.ts";
import type { TimelineText } from "../../../app/src/screens/main/timeline-model.ts";

const text: TimelineText = {
  line: "Linie",
  construction: "Hilfslinie",
  rectangle: "Rechteck",
  circle: "Kreis",
  shape: (kind, n) => `${kind} ${n}`,
  constructionNamed: (name) => `${name} (Hilfslinie)`,
  dimension: (d) => `dim ${d.kind}`,
  constraint: (_s, kind, refs) => `C:${kind}:${refs.join("+")}`,
};

const feature = (sketch: SketchData): SketchFeature => ({ id: "f1", type: "sketch", name: "Skizze1", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch });
const q = (value: number) => ({ value, unit: "mm" as const });

const sketch: SketchData = {
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 1, y: 0 }, { id: "p3", x: 0, y: 1 }],
  lines: [],
  circles: [],
  arcs: [{ id: "r4", center: "p1", start: "p2", end: "p3", construction: false }],
  ellipses: [{ id: "e5", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }],
  conics: [{ id: "o6", start: "p1", apex: "p2", end: "p3", rho: { value: 0.5 }, construction: false }],
  texts: [{ id: "t7", text: "A", font: "Geist", weight: 400, height: q(5), anchor: "p1", direction: "p2", advance: 4, contours: [], construction: false }],
  constraints: [{ id: "k8", kind: "tangent", refs: ["r4", "e5"] }, { id: "d9", kind: "arcLength", refs: ["r4"], value: q(3), driving: true, label: { x: 0, y: 0 } }],
  steps: [
    { id: "s10", kind: "arc", members: ["p1", "p2", "p3", "r4"], number: 1 },
    { id: "s11", kind: "ellipse", members: ["e5"], number: 1 },
    { id: "s12", kind: "conic", members: ["o6"], number: 1 },
    { id: "s13", kind: "text", members: ["t7"], number: 1 },
    { id: "s14", kind: "constraint", members: ["k8"] },
    { id: "s15", kind: "dimension", members: ["d9"] },
  ],
};

describe("the shape steps of the new kinds", () => {
  it("are one entry each, in the order the steps were made, with the numbered name and the symbol of their tool", () => {
    const subs = sketchSubSteps(feature(sketch), text);
    expect(subs.map((s) => [s.id, s.kind, s.glyph, s.label])).toEqual([
      ["s10", "arc", "toolArc3P", "arc 1"],
      ["s11", "ellipse", "toolEllipse", "ellipse 1"],
      ["s12", "conic", "toolConic", "conic 1"],
      ["s13", "text", "toolText", "text 1"],
      ["s14", "constraint", "conTangent", "C:tangent:r4+e5"],
      ["s15", "dimension", "dimension", "dim arcLength"],
    ]);
  });

  it("every kind of shape step has a symbol that exists, and the kinds are the ones of the protocol minus constraint and dimension", () => {
    expect([...shapeKinds].sort()).toEqual([
      "arc", "blend", "break", "centerline", "chamfer", "circle", "conic", "copy", "ellipse", "ellipseArc", "extend", "fillet", "line", "mirror", "offset", "pattern", "point", "polygon", "rectangle", "slot", "spline", "text", "trim",
    ]);
    for (const kind of shapeKinds) {
      const steps = [{ id: "s1", kind, members: [], number: 1 }];
      const [sub] = sketchSubSteps(feature({ points: [], lines: [], circles: [], constraints: [], steps }), text);
      // A step without members is listed all the same (it was made, even if everything of it was deleted later: those are dropped by the editor).
      expect([kind, sub !== undefined]).toEqual([kind, true]);
      expect([kind, glyphData[sub!.glyph] !== undefined]).toEqual([kind, true]);
    }
  });

  it("number a step of a new kind that has no number among the steps of its kind, in creation order", () => {
    const steps = [{ id: "s1", kind: "arc" as const, members: ["r1"] }, { id: "s2", kind: "arc" as const, members: ["r2"] }];
    const s: SketchData = {
      points: [],
      lines: [],
      circles: [],
      arcs: [{ id: "r1", center: "p1", start: "p2", end: "p3", construction: false }, { id: "r2", center: "p1", start: "p2", end: "p3", construction: false }],
      constraints: [],
      steps,
    };
    expect(sketchSubSteps(feature(s), text).map((x) => x.label)).toEqual(["arc 1", "arc 2"]);
  });

  it("lists an element that no step knows (a document from before the steps) by its kind", () => {
    const s: SketchData = { ...sketch, steps: [] };
    const subs = sketchSubSteps(feature(s), text);
    expect(subs.map((x) => [x.id, x.kind, x.glyph])).toEqual([
      ["r4", "arc", "toolArc3P"],
      ["e5", "ellipse", "toolEllipse"],
      ["o6", "conic", "toolConic"],
      ["t7", "text", "toolText"],
      ["k8", "constraint", "conTangent"],
      ["d9", "dimension", "dimension"],
    ]);
  });
});

describe("the symbols of the constraints", () => {
  it("name every kind of constraint with a symbol that exists", () => {
    expect(Object.keys(constraintGlyph).sort()).toEqual(["collinear", "coincident", "concentric", "curvature", "equal", "fix", "horizontal", "midpoint", "parallel", "perpendicular", "pointOnCurve", "polygon", "symmetric", "tangent", "vertical"].sort());
    for (const [kind, glyph] of Object.entries(constraintGlyph)) expect([kind, glyphData[glyph] !== undefined]).toEqual([kind, true]);
    expect(constraintGlyph.tangent).toBe("conTangent");
    expect(constraintGlyph.symmetric).toBe("conSymmetric");
    expect(constraintGlyph.curvature).toBe("conCurvature");
    expect(constraintGlyph.polygon).toBe("conPolygon");
  });
});
