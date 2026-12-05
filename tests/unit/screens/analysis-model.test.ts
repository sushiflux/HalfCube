// The decisions behind the analysis menu, the node and the properties: slider notches, the typed range, what a new entry points at, and the
// short description of a target; plus the tree rows of the node "Analysen".
import { describe, expect, it } from "vitest";
import { catalogues } from "../../../app/src/i18n/core.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import type { Analysis, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import type { ModelView } from "../../../app/src/model/index.ts";
import {
  checkRange,
  combSketches,
  defaultTargetFor,
  firstCurveTarget,
  firstEdgeTarget,
  isStop,
  nearestStop,
  parseDecimal,
  pickedCount,
  summarizeTarget,
  toggleInTarget,
  SPACING_STOPS,
  TEETH_STOPS,
  LENGTH_STOPS,
} from "../../../app/src/screens/main/analysis-model.ts";
import { ANALYSES_ROW_ID, analysisRowId, analysisRows } from "../../../app/src/screens/main/tree-model.ts";

const sketch = (id: string, withCurve = true): SketchFeature => ({
  id,
  type: "sketch",
  name: `Skizze ${id}`,
  component: "root",
  visible: true,
  plane: { kind: "originPlane", plane: "xy" },
  sketch: {
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 5, y: 0 }],
    lines: withCurve ? [{ id: "l1", p1: "p1", p2: "p2", construction: false }] : [],
    circles: [],
    constraints: [],
  },
});

const docWith = (...sketches: SketchFeature[]): HalfCubeDocument => ({ ...createEmptyDocument({ rootName: "Teil" }), timeline: sketches });
const view = (bodies: { id: string; edges: string[]; preview?: boolean }[]): ModelView =>
  ({ revision: 1, purpose: "commit", outcome: "ok", steps: [], timings: null, pending: false, bodies: bodies.map((b) => ({ id: b.id, preview: b.preview ?? false, edges: b.edges.map((name) => ({ name })), faces: [] })) }) as unknown as ModelView;

const zebra = (over: Record<string, unknown> = {}): Analysis => ({ id: "a1", kind: "zebra", name: "Zebra 1", visible: true, target: { kind: "component", component: "root" }, direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true, ...over });
const comb = (target: Analysis["target"]): Analysis => ({ id: "a2", kind: "curvatureComb", name: "Kamm 1", visible: true, target, teeth: 100, lengthScale: 20, envelope: true, side: "outside" }) as Analysis;

describe("the notches of the sliders", () => {
  it("find the nearest notch of a stored value and tell whether it is one", () => {
    expect(nearestStop(SPACING_STOPS, 14)).toBe(2);
    expect(nearestStop(SPACING_STOPS, 16)).toBe(2);
    expect(nearestStop(SPACING_STOPS, 18)).toBe(3);
    expect(nearestStop(TEETH_STOPS, 1000)).toBe(4);
    expect(nearestStop(LENGTH_STOPS, 0.001)).toBe(0);
    expect(isStop(SPACING_STOPS, 14)).toBe(true);
    expect(isStop(SPACING_STOPS, 15)).toBe(false);
  });
});

describe("a typed number", () => {
  it("is read with a decimal point or comma, a true minus sign or an exponent; anything else is not a number", () => {
    expect(parseDecimal("0,1")).toBe(0.1);
    expect(parseDecimal(" -0.25 ")).toBe(-0.25);
    expect(parseDecimal("−3")).toBe(-3);
    expect(parseDecimal("1e-3")).toBe(0.001);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
    expect(parseDecimal("1,2,3")).toBeNull();
    expect(parseDecimal("0.1 mm")).toBeNull();
    expect(parseDecimal("Infinity")).toBeNull();
  });
});

describe("the typed range", () => {
  it("is fine when both ends are numbers and the low one is below the high one", () => {
    expect(checkRange("mean", "-0,2", "0,3")).toMatchObject({ ok: true, min: -0.2, max: 0.3, minIssue: null, maxIssue: null });
  });

  it("names the problem at the field it is about, on every keystroke", () => {
    expect(checkRange("mean", "", "0.1")).toMatchObject({ ok: false, minIssue: "main.analysis.range.notNumber", maxIssue: null });
    expect(checkRange("mean", "-1", "x")).toMatchObject({ ok: false, minIssue: null, maxIssue: "main.analysis.range.notNumber" });
    expect(checkRange("mean", "1", "1")).toMatchObject({ ok: false, maxIssue: "main.analysis.range.order" });
    expect(checkRange("gaussian", "0.5", "0.1")).toMatchObject({ ok: false, maxIssue: "main.analysis.range.order" });
  });

  it("wants a high end above 0 for the maximum curvature, which is never negative", () => {
    expect(checkRange("max", "-0.3", "-0.1")).toMatchObject({ ok: false, maxIssue: "main.analysis.range.maxPositive" });
    expect(checkRange("max", "-0.3", "0.1").ok).toBe(true);
    expect(checkRange("mean", "-0.3", "-0.1").ok).toBe(true);
  });
});

describe("what a new entry points at", () => {
  it("is the component for a zebra and a map, whatever else the document holds", () => {
    expect(defaultTargetFor("zebra", docWith(), view([]), null)).toEqual({ kind: "component", component: "root" });
    expect(defaultTargetFor("curvatureMap", docWith(sketch("f1")), view([]), "f1")).toEqual({ kind: "component", component: "root" });
  });

  it("is, for a comb, the selected sketch, else the newest sketch with a curve, else the first edge of a body, else nothing", () => {
    const doc = docWith(sketch("f1"), sketch("f2"), sketch("f3", false));
    expect(defaultTargetFor("curvatureComb", doc, view([]), "f1")).toEqual({ kind: "sketch", sketch: "f1" });
    expect(defaultTargetFor("curvatureComb", doc, view([]), "f3")).toEqual({ kind: "sketch", sketch: "f2" });
    expect(defaultTargetFor("curvatureComb", docWith(), view([{ id: "b1", edges: ["f1:start:c3", "f1:end:c3"] }]), null)).toEqual({ kind: "edges", edges: [{ body: "b1", edge: "f1:start:c3" }] });
    expect(defaultTargetFor("curvatureComb", docWith(), view([{ id: "b1", edges: [], preview: false }, { id: "b2", edges: ["e"], preview: true }]), null)).toBeNull();
    expect(combSketches(doc).map((s) => s.id)).toEqual(["f1", "f2"]);
  });

  it("offers the first edge and the first curve as starting targets for the switch of a comb", () => {
    expect(firstEdgeTarget(view([{ id: "b1", edges: ["x"] }]))).toEqual({ kind: "edges", edges: [{ body: "b1", edge: "x" }] });
    expect(firstEdgeTarget(view([]))).toBeNull();
    expect(firstCurveTarget(docWith(sketch("f1"), sketch("f2")))).toEqual({ kind: "sketchCurves", sketch: "f2", curves: ["l1"] });
    expect(firstCurveTarget(docWith(sketch("f1", false)))).toBeNull();
  });
});

describe("what the comb needs, in words", () => {
  const onlyThe = (kind: "arcs" | "ellipses" | "splines" | "conics"): SketchFeature => {
    const f = sketch("f9", false);
    const data = f.sketch;
    const curves = {
      arcs: { arcs: [{ id: "r1", center: "p1", start: "p2", end: "p2", construction: false }] },
      ellipses: { ellipses: [{ id: "e1", center: "p1", majorEnd: "p2", minorEnd: "p2", construction: false }] },
      splines: { splines: [{ id: "n1", degree: 3, poles: ["p1", "p2"], knots: [0, 1], mults: [4, 4], construction: false }] },
      conics: { conics: [{ id: "o1", start: "p1", apex: "p2", end: "p2", rho: { value: 0.5 }, construction: false }] },
    }[kind];
    return { ...f, sketch: { ...data, ...curves } };
  };

  it("a comb sits on arcs, ellipses, splines and conics as well, so a sketch with only these is a target", () => {
    for (const kind of ["arcs", "ellipses", "splines", "conics"] as const) {
      expect([kind, combSketches(docWith(onlyThe(kind))).map((x) => x.id)]).toEqual([kind, ["f9"]]);
      expect([kind, defaultTargetFor("curvatureComb", docWith(onlyThe(kind)), view([]), null)]).toEqual([kind, { kind: "sketch", sketch: "f9" }]);
    }
  });

  it("the texts that say what is missing name lines or curves, not lines or circles alone", () => {
    for (const language of ["de", "en"] as const) {
      const main = catalogues[language].main.analysis;
      for (const text of [main.noCombTarget, main.target.noCurves, main.target.noSketch]) {
        expect([language, /Kreise|circles/.test(text)]).toEqual([language, false]);
        expect([language, (language === "de" ? /Kurven/ : /curves/).test(text)]).toEqual([language, true]);
      }
    }
  });
});

describe("the description of a target", () => {
  it("names the component, all bodies, the faces, the edges, the curves with their sketch and the sketch", () => {
    const doc = docWith(sketch("f1"));
    expect(summarizeTarget(doc, zebra())).toEqual({ kind: "component", name: "Teil" });
    expect(summarizeTarget(doc, zebra({ target: { kind: "component", component: "gone" } }))).toEqual({ kind: "missing" });
    expect(summarizeTarget(doc, zebra({ target: { kind: "allBodies" } }))).toEqual({ kind: "allBodies" });
    expect(summarizeTarget(doc, zebra({ target: { kind: "faces", faces: [{ body: "b1", face: "f" }, { body: "b1", face: "g" }] } }))).toEqual({ kind: "faces", count: 2 });
    expect(summarizeTarget(doc, comb({ kind: "edges", edges: [{ body: "b1", edge: "e" }] }))).toEqual({ kind: "edges", count: 1 });
    expect(summarizeTarget(doc, comb({ kind: "sketchCurves", sketch: "f1", curves: ["l1"] }))).toEqual({ kind: "curves", count: 1, sketch: "Skizze f1" });
    expect(summarizeTarget(doc, comb({ kind: "sketch", sketch: "f1" }))).toEqual({ kind: "sketch", sketch: "Skizze f1" });
    expect(summarizeTarget(doc, comb({ kind: "sketch", sketch: "f9" }))).toEqual({ kind: "missing" });
  });
});

describe("a click on an element in the pick mode", () => {
  it("adds a face that is not in the target and takes one out that is, starting from a component", () => {
    const one = toggleInTarget(zebra(), { faces: { body: "b1", face: "f1:start" } });
    expect(one).toEqual({ kind: "faces", faces: [{ body: "b1", face: "f1:start" }] });
    const two = toggleInTarget(zebra({ target: one! }), { faces: { body: "b1", face: "f1:end" } });
    expect((two as { faces: unknown[] }).faces).toHaveLength(2);
    const back = toggleInTarget(zebra({ target: two! }), { faces: { body: "b1", face: "f1:start" } });
    expect(back).toEqual({ kind: "faces", faces: [{ body: "b1", face: "f1:end" }] });
    // The last one is not taken out (a target is never empty).
    expect(toggleInTarget(zebra({ target: back! }), { faces: { body: "b1", face: "f1:end" } })).toBeNull();
  });

  it("keeps edges and curves apart by the kind of the entry and starts again on a curve of another sketch", () => {
    expect(toggleInTarget(zebra(), { edges: { body: "b1", edge: "e" } })).toBeNull();
    expect(toggleInTarget(comb({ kind: "sketch", sketch: "f1" }), { faces: { body: "b1", face: "f" } })).toBeNull();
    const e = toggleInTarget(comb({ kind: "edges", edges: [{ body: "b1", edge: "e1" }] }), { edges: { body: "b1", edge: "e2" } });
    expect(e).toEqual({ kind: "edges", edges: [{ body: "b1", edge: "e1" }, { body: "b1", edge: "e2" }] });
    const c = toggleInTarget(comb({ kind: "sketchCurves", sketch: "f1", curves: ["l1"] }), { curve: { sketch: "f2", id: "c3" } });
    expect(c).toEqual({ kind: "sketchCurves", sketch: "f2", curves: ["c3"] });
    expect(pickedCount(comb(c!))).toBe(1);
    expect(pickedCount(zebra())).toBe(0);
  });
});

describe("the node Analysen in the tree", () => {
  const entries = [zebra(), comb({ kind: "sketch", sketch: "f1" })];

  it("has the node with the number of entries and, when open, one row per entry with its eye and what it points at", () => {
    const rows = analysisRows(entries, true, { analyses: "Analysen" }, (e) => `Ziel ${e.id}`);
    expect(rows.map((r) => r.id)).toEqual([ANALYSES_ROW_ID, analysisRowId("a1"), analysisRowId("a2")]);
    expect(rows[0]).toMatchObject({ kind: "analyses", label: "Analysen", count: 2, depth: 0, expanded: true, hasChildren: true });
    expect(rows[1]).toMatchObject({ kind: "analysis", label: "Zebra 1", analysisId: "a1", analysisKind: "zebra", detail: "Ziel a1", depth: 1, eye: { shown: true, covered: false } });
    expect(rows[2]).toMatchObject({ analysisKind: "curvatureComb", eye: { shown: true, covered: false } });
  });

  it("shows the eye of a hidden entry off and leaves the entries out while it is closed", () => {
    expect(analysisRows([zebra({ visible: false })], true, { analyses: "A" }, () => "")[1]!.eye).toEqual({ shown: false, covered: false });
    const closed = analysisRows(entries, false, { analyses: "A" }, () => "");
    expect(closed).toHaveLength(1);
    expect(closed[0]).toMatchObject({ expanded: false, count: 2 });
    expect(analysisRows([], true, { analyses: "A" }, () => "")).toHaveLength(1);
  });
});
