// The places that used to count only lines and circles now count every curve of a sketch (document/sketch-elements.ts, curveElements): a sketch
// made only of arcs, ellipses, splines or conics is not empty; a closed one is offered for extruding; a comb can sit on its curves; the
// selection keeps the ids of arcs. Text is a curve for counting (it makes areas) but no curve for a comb.
import { beforeEach, describe, expect, it } from "vitest";
import { drawnCurvesOf, resolveCombTarget } from "../../../app/src/document/analysis-targets.ts";
import { curveElements } from "../../../app/src/document/sketch-elements.ts";
import type { HalfCubeDocument, SketchData, SketchFeature } from "../../../app/src/document/types.ts";
import type { ProfileView, SketchProfiles } from "../../../app/src/model/index.ts";
import { allProfiles, followFinishedSketches, ProfileCatalogue } from "../../../app/src/screens/main/profile-catalogue.ts";
import { combSketches, defaultTargetFor, firstCurveTarget } from "../../../app/src/screens/main/analysis-model.ts";
import { chipState } from "../../../app/src/screens/sketch/missing-model.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { sketchStatus } from "../../../app/src/screens/sketch/status-model.ts";
import { document as baseDocument } from "../../fixtures/engine/cases.ts";
import { FakeEditor, FakeLayer } from "./fakes.ts";
import { viewArc } from "./arc-harness.ts";

const frame = { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
const area = (key: string): ProfileView => ({ key, outer: [], holes: [], area: 1, determined: true, loopsDetermined: [true], fill: { positions: new Float32Array(), indices: new Uint32Array() }, loops: [] });
const flush = () => new Promise((r) => setTimeout(r, 0));

const pts = [
  { id: "p1", x: 0, y: 0 },
  { id: "p2", x: 10, y: 0 },
  { id: "p3", x: 5, y: 0 },
  { id: "p4", x: 5, y: 5 },
  { id: "p5", x: 5, y: -5 },
];
/** Two arcs through (0, 0) and (10, 0), one above and one below: a closed lens. */
const lens: SketchData = {
  points: pts,
  lines: [],
  circles: [],
  arcs: [
    { id: "r1", center: "p3", start: "p2", end: "p1", construction: false },
    { id: "r2", center: "p3", start: "p1", end: "p2", construction: false },
  ],
  constraints: [],
};
const ellipseOnly: SketchData = {
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 10, y: 0 }, { id: "p3", x: 0, y: 5 }],
  lines: [],
  circles: [],
  ellipses: [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p3", construction: false }],
  constraints: [],
};
const splineOnly: SketchData = {
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 5, y: 5 }, { id: "p3", x: 10, y: 0 }],
  lines: [],
  circles: [],
  splines: [{ id: "n1", degree: 2, poles: ["p1", "p2", "p3"], knots: [0, 1], mults: [3, 3], construction: false }],
  constraints: [],
};
const conicOnly: SketchData = {
  points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 5, y: 5 }, { id: "p3", x: 10, y: 0 }],
  lines: [],
  circles: [],
  conics: [{ id: "o1", start: "p1", apex: "p2", end: "p3", rho: { value: 0.5 }, construction: false }],
  constraints: [],
};
const empty: SketchData = { points: [], lines: [], circles: [], constraints: [] };

const feature = (id: string, sketch: SketchData): SketchFeature => ({ id, type: "sketch", name: `Skizze ${id}`, component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch });
const docOf = (...features: SketchFeature[]): HalfCubeDocument => ({ ...baseDocument({ points: [], lines: [], circles: [], constraints: [] }), timeline: features });

describe("what counts as a curve", () => {
  it("lists every kind in the order lines, circles, arcs, ellipses, splines, conics, texts", () => {
    expect(curveElements(lens).map((c) => [c.kind, c.id])).toEqual([["arc", "r1"], ["arc", "r2"]]);
    expect(curveElements(ellipseOnly).map((c) => c.kind)).toEqual(["ellipse"]);
    expect(curveElements(splineOnly).map((c) => c.kind)).toEqual(["spline"]);
    expect(curveElements(conicOnly).map((c) => c.kind)).toEqual(["conic"]);
    expect(curveElements(empty)).toEqual([]);
  });
});

describe("the extrude catalogue follows sketches made of any curve", () => {
  let asked: string[];
  let catalogue: ProfileCatalogue;
  beforeEach(() => {
    asked = [];
    // The engine's answer by hand: every sketch with curves has one closed area (the lens and the others are closed), an empty one none.
    catalogue = new ProfileCatalogue((f) => {
      asked.push(f.id);
      return Promise.resolve<SketchProfiles>({ frame, profiles: curveElements(f.sketch).length > 0 ? [area(`${f.id}-area`)] : [] });
    });
  });

  it("asks for a sketch of only arcs, only an ellipse, only a spline or only a conic, and not for an empty one", async () => {
    const doc = docOf(feature("f1", lens), feature("f2", ellipseOnly), feature("f3", splineOnly), feature("f4", conicOnly), feature("f5", empty));
    followFinishedSketches(catalogue, doc, null, true, () => null);
    await flush();
    expect(asked).toEqual(["f1", "f2", "f3", "f4"]);
  });

  it("offers the closed sketch of arcs for extruding", async () => {
    followFinishedSketches(catalogue, docOf(feature("f1", lens)), null, true, () => null);
    await flush();
    expect(allProfiles(catalogue.getSnapshot())).toEqual([{ sketchId: "f1", regionId: "f1-area" }]);
  });

  it("does not offer a sketch that is open (the one being edited) or one whose curves make no closed area", async () => {
    const open = new ProfileCatalogue((f) => {
      asked.push(f.id);
      return Promise.resolve<SketchProfiles>({ frame, profiles: [] });
    });
    followFinishedSketches(open, docOf(feature("f1", lens), feature("f2", lens)), "f2", true, () => null);
    await flush();
    expect(asked).toEqual(["f1"]);
    expect(allProfiles(open.getSnapshot())).toEqual([]);
  });
});

describe("the sketch is not empty with only arcs, an ellipse or a spline", () => {
  const view = (sketch: Partial<SketchData>, points = true) => {
    const editor = new FakeEditor();
    editor.view = {
      ...editor.view,
      points: points ? (sketch.points ?? []).map((p) => ({ ...p, state: "under" as const })) : [],
      arcs: (sketch.arcs ?? []).map((a) => ({ ...a, state: "under" as const })),
      ellipses: (sketch.ellipses ?? []).map((e) => ({ ...e, state: "under" as const })),
      splines: (sketch.splines ?? []).map((n) => ({ ...n, state: "under" as const })),
      conics: (sketch.conics ?? []).map((o) => ({ ...o, state: "under" as const })),
      dof: 3,
    };
    return editor.view;
  };

  it("the status says it is drawn, not empty and not 'drawing' (also when only the curve is there)", () => {
    for (const sketch of [lens, ellipseOnly, splineOnly, conicOnly]) {
      expect(sketchStatus(view(sketch), false)).toEqual({ kind: "under", dof: 3 });
      expect(sketchStatus(view(sketch, false), false)).toEqual({ kind: "under", dof: 3 });
    }
    expect(sketchStatus(view(empty), false).kind).toBe("none");
    expect(sketchStatus(view(empty), true).kind).toBe("draw");
  });

  it("the chip of what is still missing counts them as something drawn", () => {
    for (const sketch of [lens, ellipseOnly, splineOnly, conicOnly]) expect(chipState(view(sketch, false)).kind).not.toBe("none");
    // Arcs and an ellipse: the engine's facts are missing in this view, so the chip counts the degrees of freedom.
    for (const sketch of [lens, ellipseOnly]) expect(chipState(view(sketch))).toEqual({ kind: "open", count: 3 });
    // A spline or a conic is listed by its free points (screens/sketch/missing-curves.ts): one entry each, and the chip counts the entries.
    for (const sketch of [splineOnly, conicOnly]) expect(chipState(view(sketch))).toEqual({ kind: "open", count: 1 });
    expect(chipState(view(empty))).toEqual({ kind: "none" });
  });
});

describe("a comb can sit on any curve but text", () => {
  const withText: SketchData = {
    ...lens,
    texts: [{ id: "t1", text: "A", font: "Geist", weight: 400, height: { value: 5, unit: "mm" }, anchor: "p1", direction: "p2", advance: 10, contours: [], construction: false } as never],
    constraints: [],
  };

  it("names the drawn curves with their kinds: lines, circles, arcs, ellipses, splines and conics; construction and text are left out", () => {
    const mixed: SketchData = {
      ...lens,
      lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }, { id: "l2", p1: "p1", p2: "p2", construction: true }],
      circles: [{ id: "c1", center: "p3", radius: 2, construction: false }],
      ellipses: ellipseOnly.ellipses!,
      splines: splineOnly.splines!,
      conics: conicOnly.conics!,
    };
    expect(drawnCurvesOf(mixed)).toEqual([
      { id: "l1", type: "line" },
      { id: "c1", type: "circle" },
      { id: "r1", type: "arc" },
      { id: "r2", type: "arc" },
      { id: "e1", type: "ellipse" },
      { id: "n1", type: "spline" },
      { id: "o1", type: "conic" },
    ]);
    expect(drawnCurvesOf(withText).map((c) => c.id)).toEqual(["r1", "r2"]);
  });

  it("a sketch of arcs only is a target of a comb, the whole sketch or chosen curves, and a curve that is not there is a soft gap", () => {
    const doc = docOf(feature("f1", lens));
    expect(combSketches(doc).map((f) => f.id)).toEqual(["f1"]);
    expect(firstCurveTarget(doc)).toEqual({ kind: "sketchCurves", sketch: "f1", curves: ["r1"] });
    const whole = resolveCombTarget(doc, { kind: "sketch", sketch: "f1" });
    expect(whole.kind === "sketch" && whole.curves).toEqual([{ id: "r1", type: "arc" }, { id: "r2", type: "arc" }]);
    const some = resolveCombTarget(doc, { kind: "sketchCurves", sketch: "f1", curves: ["r2", "r9", "r2"] });
    expect(some.kind === "sketch" && some.curves).toEqual([{ id: "r2", type: "arc" }]);
    expect(some.gaps).toEqual([{ kind: "curve", sketch: "f1", id: "r9" }]);
    expect(defaultTargetFor("curvatureComb", doc, { bodies: [] } as never, null)).toEqual({ kind: "sketch", sketch: "f1" });
  });

  it("a sketch of only text has no curve a comb can sit on", () => {
    const textOnly: SketchData = { ...empty, texts: withText.texts };
    expect(combSketches(docOf(feature("f1", textOnly)))).toEqual([]);
    const gaps = resolveCombTarget(docOf(feature("f1", textOnly)), { kind: "sketchCurves", sketch: "f1", curves: ["t1"] });
    expect(gaps.gaps).toEqual([{ kind: "curve", sketch: "f1", id: "t1" }]);
  });
});

describe("the selection keeps the arcs it holds", () => {
  it("drops the id of an element that is gone, keeps the ids of arcs, ellipses and other curves that are there", () => {
    const editor = new FakeEditor();
    const layer = new FakeLayer(editor);
    const session = new SketchSession({
      editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: () => Promise.resolve("cancel"),
      decimalComma: false,
    });
    editor.seed({ points: [["p1", 0, 0], ["p2", 10, 0], ["p3", 5, 0]] });
    editor.view.arcs.push(viewArc("r5", "p3", "p2", "p1"));
    editor.view.ellipses.push({ id: "e6", center: "p3", majorEnd: "p2", minorEnd: "p1", construction: false, state: "under" });
    session.select(["r5", "e6", "r99", "l99"]);
    // The next change of the sketch (any) prunes what is no longer there.
    editor.seed({});
    expect(session.getState().selection).toEqual(["r5", "e6"]);
    session.dispose();
  });
});
