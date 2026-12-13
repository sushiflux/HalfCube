// A step never refers to a sketch's projected geometry (@edge:, @vertex:, @center:) or its fixed references (@origin, @axisU, @axisV): the
// engine works them out at every rebuild, they are in none of the sketch's own lists, and the engine refuses a step naming one with
// bad_document for the whole rebuild (engine/src/features/geom_ref.cpp checkGeomRef, sketch curve and sketch point). The document check
// names each such reference with a text of its own, every pick of the 3D view turns only the sketch's own curves into references, and a
// command that names one is refused before anything changes. The one exception is the curves of a rib and a web: the engine reads them from
// the solved sketch, so a curve a sketch projects is a curve for them (and the rebuild says projected_curve_gone when it is no longer there).
import { describe, expect, it } from "vitest";
import type { Feature, GeomRef, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import { entityNumber, featureSketchData } from "../../../app/src/screens/main/view-bridge.ts";
import { chainElementOf } from "../../../app/src/steps/common/chain-pick.ts";
import { datumPick } from "../../../app/src/steps/construction-common/pick.ts";
import { pathCurveOf } from "../../../app/src/steps/pattern/pattern-pick.ts";
import { curvePick } from "../../../app/src/steps/wall-common/curves.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { KIND_SAMPLES, STEP } from "../../fixtures/kinds/samples.ts";
import { setup } from "../commands/helpers.ts";

const edge: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" };
const centre: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "@center:b1/f2:end:c1" };
const vertex: GeomRef = { kind: "sketchPoint", sketch: "f1", point: "@vertex:b1/f2:end:p1" };
const own: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };

/** The problems of the sample step of a kind with some of its fields changed. */
function problemsWith(type: Feature["type"], change: Record<string, unknown>): string[] {
  const doc = KIND_SAMPLES[type]();
  const changed: HalfCubeDocument = { ...doc, timeline: doc.timeline.map((f) => (f.id === STEP ? { ...f, ...change } : f)) };
  return stepProblems(changed, type);
}

const text = (path: string, id: string, instead: string): string =>
  `document.timeline[2].${path} (${STEP}) names "${id}", a projected or fixed reference of sketch f1, which is worked out at every rebuild and is no element of the sketch; a step cannot refer to it. Name ${instead} instead.`;
const CURVE = "a curve of the sketch itself or an edge of a body";
const LINE = "a line of the sketch itself or an edge of a body";
const ROUND = "a circle, arc, ellipse or ellipse arc of the sketch itself (its centre) or a corner of a body";
const POINT = "a point of the sketch itself or a corner of a body";

describe("the document check", () => {
  it("takes a projected curve for a curve of a rib and a web, and still names it in every other field that takes a curve: the path of a sweep, a pipe and a pattern, the guides of a loft", () => {
    expect(problemsWith("rib", { curves: [edge] })).toEqual([]);
    expect(problemsWith("web", { curves: [own, edge] })).toEqual([]);
    expect(problemsWith("sweep", { path: [edge] })).toEqual([text("path[0]", "@edge:b1/f2:end:l1", CURVE)]);
    expect(problemsWith("pipe", { path: [own, edge] })).toEqual([text("path[1]", "@edge:b1/f2:end:l1", CURVE)]);
    expect(problemsWith("pattern", { layout: "path", path: [edge] })).toContain(text("path[0]", "@edge:b1/f2:end:l1", CURVE));
    expect(problemsWith("loft", { guide: "centreLine", centreLine: [edge] })).toEqual([text("centreLine[0]", "@edge:b1/f2:end:l1", CURVE)]);
    expect(problemsWith("loft", { guide: "rails", rails: [{ curves: [edge] }] })).toEqual([text("rails[0].curves[0]", "@edge:b1/f2:end:l1", CURVE)]);
  });

  it("names a projected line or a sketch axis as an axis, a projected centre or end as a point", () => {
    expect(problemsWith("revolve", { axis: edge })).toEqual([text("axis", "@edge:b1/f2:end:l1", LINE)]);
    expect(problemsWith("revolve", { axis: { kind: "sketchCurve", sketch: "f1", curve: "@axisU" } })).toEqual([text("axis", "@axisU", LINE)]);
    expect(problemsWith("pattern", { direction1: edge })).toEqual([text("direction1", "@edge:b1/f2:end:l1", LINE)]);
    expect(problemsWith("emboss", { direction: edge })).toEqual([text("direction", "@edge:b1/f2:end:l1", LINE)]);
    expect(problemsWith("hole", { placement: { kind: "points", points: [centre, vertex] } })).toEqual([
      text("placement.points[0]", "@center:b1/f2:end:c1", ROUND),
      text("placement.points[1]", "@vertex:b1/f2:end:p1", POINT),
    ]);
    expect(problemsWith("constructionAxis", { definition: { kind: "twoPoints", point1: vertex, point2: { kind: "originPoint" } } })).toEqual([
      text("definition.point1", "@vertex:b1/f2:end:p1", POINT),
    ]);
    expect(problemsWith("loft", { sections: [{ profile: { sketch: "f1", region: "l1,l2,l3,l4" } }, { point: vertex }] })).toEqual([text("sections[1].point", "@vertex:b1/f2:end:p1", POINT)]);
  });

  it("takes a projected curve for a wall only as a curve, never as a point or an axis, and only of a sketch that comes earlier", () => {
    expect(problemsWith("rib", { curves: [{ ...edge, sketch: "f99" }] })[0]).toContain(`refers to "f99", which is no sketch earlier in the timeline`);
    expect(problemsWith("rib", { curves: [vertex] })[0]).toContain("a sketch point, which is never a curve");
  });

  it("keeps the own curves and points of the sketch, and the other texts for an id the sketch does not have", () => {
    expect(problemsWith("rib", { curves: [own] })).toEqual([]);
    expect(problemsWith("rib", { curves: [{ ...own, curve: "l99" }] })[0]).toContain(`names "l99", which is no line, circle, arc`);
  });
});

describe("the picks of the 3D view", () => {
  it("never give a projected curve: a finished sketch is drawn with its own curves only, and an entity no own curve has is no curve", () => {
    const doc = faceJoinDocument();
    const sketch = doc.timeline.find((f): f is SketchFeature => f.type === "sketch")!;
    const world = { bodies: [], timeline: doc.timeline };
    const drawn = featureSketchData(sketch).entities;
    expect(drawn.length).toBeGreaterThan(0);
    for (const entity of drawn) {
      const element = chainElementOf({ kind: "sketch", sketchId: sketch.id, entityId: entity.id }, world);
      expect("geom" in element && element.geom.kind === "sketchCurve" && !element.geom.curve.startsWith("@")).toBe(true);
    }
    // The number a projected id would get (view-bridge.ts entityNumber): no own curve has it, so every pick refuses it.
    const projected = { kind: "sketch", sketchId: sketch.id, entityId: entityNumber("@edge:b1/f2:end:l1") } as const;
    expect(projected.entityId).toBe(-1);
    expect(chainElementOf(projected, world)).toEqual({ refusal: "notUsable" });
    expect(curvePick(projected, world, [])).toEqual({ refusal: "notUsable" });
    expect(pathCurveOf(projected, [], doc.timeline)).toBeNull();
    expect(datumPick(projected, world)).toEqual({ refusal: "wrongKind" });
  });
});

describe("the commands", () => {
  it("take a projected curve for a rib and a web: the step is made, the engine says at the rebuild whether the sketch projects it", async () => {
    for (const id of ["rib.create", "web.create"]) {
      const { commands, store } = setup();
      store.commit(faceJoinDocument());
      const r = await commands.run(id, { sketch: "f1", curves: ["@edge:b1/f2:end:l1"], body: "b1" });
      expect(r).toMatchObject({ ok: true });
      const made = store.getSnapshot().timeline.find((f) => f.type === id.slice(0, 3));
      expect(made).toMatchObject({ curves: [{ kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" }] });
    }
  });

  it("refuse a projected curve before anything changes where only own curves are read", async () => {
    const calls: [string, Record<string, unknown>, string][] = [
      ["sweep.create", { profiles: [{ sketch: "f1", region: "l1,l2,l3,l4" }], path: [edge] }, "path[0]"],
      ["revolve.create", { profiles: [{ sketch: "f1", region: "l1,l2,l3,l4" }], axis: edge }, "axis"],
    ];
    for (const [id, params, path] of calls) {
      const { commands, store } = setup();
      store.commit(faceJoinDocument());
      const before = store.getSnapshot();
      const r = await commands.run(id, params);
      expect(r).toMatchObject({ ok: false, error: { code: "invalid" } });
      expect(JSON.stringify(r)).toContain(`.${path} (`);
      expect(JSON.stringify(r)).toContain("a projected or fixed reference of sketch f1");
      expect(store.getSnapshot()).toBe(before);
    }
  });
});
