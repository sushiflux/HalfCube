// The elliptical arc in the models the sketch screen reads from the view: its line type, the curves the list of what is missing does not cover,
// and the geometry count of the text form. The view is a local literal (the shared stand-in knows no elliptical arcs).
import { describe, expect, it } from "vitest";
import type { SketchView } from "../../../app/src/model/index.ts";
import { lineTypeChoice } from "../../../app/src/screens/sketch/line-type-model.ts";
import { hasUncoveredCurves } from "../../../app/src/screens/sketch/missing-model.ts";
import { sketchGeometryCount } from "../../../app/src/screens/sketch/text-form.ts";

const state = "free" as never;
const arc = (id: string, construction: boolean) => ({ id, center: "p1", majorEnd: "p2", minorEnd: "p3", start: "p4", end: "p5", construction, state });

const view = (extra: Partial<SketchView> = {}): SketchView =>
  ({ points: [], lines: [], circles: [], arcs: [], ellipses: [], ellipseArcs: [], splines: [], conics: [], texts: [], patterns: [], ...extra }) as unknown as SketchView;

describe("line type", () => {
  it("an elliptical arc has one, like the other curves", () => {
    const v = view({ ellipseArcs: [arc("u1", false), arc("u2", true)] });
    expect(lineTypeChoice(v, ["u1"])).toEqual({ ids: ["u1"], current: "normal", canCenterline: false });
    expect(lineTypeChoice(v, ["u2"])).toEqual({ ids: ["u2"], current: "construction", canCenterline: false });
    expect(lineTypeChoice(v, ["u1", "u2"])).toMatchObject({ current: "mixed" });
  });
});

describe("curves the facts do not cover", () => {
  // The engine analyses an elliptical arc through its points since the freedom analysis knows arcs and ellipses; the list of what is
  // missing therefore covers it like any other curve (splines, conics and text are what is left, see missing-uncovered.test.ts).
  it("an elliptical arc is covered: the list names what is free of it instead of saying it is not covered", () => {
    expect(hasUncoveredCurves(view())).toBe(false);
    expect(hasUncoveredCurves(view({ ellipseArcs: [] }))).toBe(false);
    expect(hasUncoveredCurves(view({ ellipseArcs: [arc("u1", false)] }))).toBe(false);
  });
});

describe("the geometry count of the text form", () => {
  it("counts an elliptical arc like any curve", () => {
    expect(sketchGeometryCount(view({ ellipseArcs: [arc("u1", false), arc("u2", false)] }))).toBe(2);
    expect(sketchGeometryCount(view())).toBe(0);
  });
});
