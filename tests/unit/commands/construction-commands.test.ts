// constructionPlane.create/.edit, constructionAxis.create/.edit and constructionPoint.create/.edit: each commits one undo step after the engine's preview of exactly that step
// did not fail, refuses what the document check rules out (a reference to a later step), and passes the engine's refusal on (datum_degenerate,
// reference_unsuitable). And sketch.create on a construction plane.
import { describe, expect, it } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult, undoDepth, type FakeEngineOptions } from "./helpers.ts";

function setup(doc: HalfCubeDocument = faceJoinDocument(), options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  return { model, commands: model.commands, store: model.document, engine };
}

const last = <F>(doc: HalfCubeDocument) => doc.timeline.at(-1) as F;
const degenerate: Problem = { code: "datum_degenerate", message: "Construction plane f9 cannot be made (test).", refs: [] };

describe("constructionPlane.create", () => {
  it("makes an offset plane from a face with a 10 mm start distance, as one undo step", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } }));
    const plane = last<ConstructionPlaneFeature>(store.getSnapshot());
    expect(plane).toMatchObject({ id: r.feature, type: "constructionPlane", visible: true, component: "root", definition: { kind: "offset", distance: { value: 10, unit: "mm" } } });
    expect(plane.name).toMatch(/\d$/);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("makes a plane at an angle (90° by default) and a midplane", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("constructionPlane.create", { kind: "angle", axis: { kind: "originAxis", axis: "x" }, plane: { kind: "originPlane", plane: "xy" } }));
    expect(last<ConstructionPlaneFeature>(store.getSnapshot()).definition).toEqual({
      kind: "angle",
      axis: { kind: "originAxis", axis: "x" },
      plane: { kind: "originPlane", plane: "xy" },
      angle: { value: 90, unit: "deg" },
    });
    okResult(await commands.run("constructionPlane.create", { kind: "midplane", plane1: { kind: "originPlane", plane: "xy" }, plane2: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } }));
    expect(last<ConstructionPlaneFeature>(store.getSnapshot()).definition.kind).toBe("midplane");
  });

  it("refuses missing and foreign fields, and a kind of reference that is never a plane", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("constructionPlane.create", { kind: "offset" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "plane", code: "required" }] } } });
    expect(await commands.run("constructionPlane.create", { kind: "midplane", plane1: { kind: "originPlane", plane: "xy" }, plane2: { kind: "originPlane", plane: "yz" }, distance: "3" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "distance", code: "notAllowed" }] } },
    });
    expect(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originAxis", axis: "x" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("passes the engine's refusal on and commits nothing", async () => {
    const { commands, store } = setup(faceJoinDocument(), { stepProblem: (s) => (s.type === "constructionPlane" ? degenerate : null) });
    const before = store.getSnapshot();
    expect(await commands.run("constructionPlane.create", { kind: "midplane", plane1: { kind: "originPlane", plane: "xy" }, plane2: { kind: "originPlane", plane: "xy" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "datum_degenerate" } } },
    });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("constructionPlane.edit", () => {
  it("changes the distance and keeps the reference, as one undo step; switching the kind needs its references", async () => {
    const { commands, store } = setup();
    const { feature } = okResult<{ feature: string }>(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" } }));
    const depth = undoDepth(store);
    okResult(await commands.run("constructionPlane.edit", { feature, distance: "-4" }));
    expect(last<ConstructionPlaneFeature>(store.getSnapshot()).definition).toEqual({ kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: -4, unit: "mm" } });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("constructionPlane.edit", { feature, kind: "angle" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("constructionPlane.edit", { feature: "f1", distance: "4" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuses a reference to a step after the plane (the document check)", async () => {
    const { commands, store } = setup();
    const { feature: first } = okResult<{ feature: string }>(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" } }));
    const { feature: second } = okResult<{ feature: string }>(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "construction", step: first } }));
    const before = store.getSnapshot();
    expect(await commands.run("constructionPlane.edit", { feature: first, plane: { kind: "construction", step: second } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "reference_not_before" } },
    });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("constructionAxis.create and .edit", () => {
  it("makes an axis along an edge and changes it to a face axis", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const { feature } = okResult<{ feature: string }>(await commands.run("constructionAxis.create", { edge: { body: "b1", edge: "f2:lateral:p2" } }));
    expect(last<ConstructionAxisFeature>(store.getSnapshot()).definition).toEqual({ kind: "edge", edge: { body: "b1", edge: "f2:lateral:p2" } });
    okResult(await commands.run("constructionAxis.edit", { feature, face: { body: "b1", face: "f2:side:l1" } }));
    expect(last<ConstructionAxisFeature>(store.getSnapshot()).definition).toEqual({ kind: "faceAxis", face: { body: "b1", face: "f2:side:l1" } });
    expect(undoDepth(store)).toBe(depth + 2);
  });

  it("refuses no input and both inputs, and passes reference_unsuitable on", async () => {
    const unsuitable: Problem = { code: "reference_unsuitable", message: "The face is not round (test).", refs: [] };
    const { commands, store } = setup(faceJoinDocument(), { stepProblem: (s) => (s.type === "constructionAxis" ? unsuitable : null) });
    const before = store.getSnapshot();
    expect(await commands.run("constructionAxis.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("constructionAxis.create", { face: { body: "b1", face: "f2:end" }, edge: { body: "b1", edge: "f2:lateral:p1" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("constructionAxis.create", { face: { body: "b1", face: "f2:end" } })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "reference_unsuitable" } } } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("sketch.create on a construction plane", () => {
  it("creates the sketch on the plane with the up direction of the rule, once the plane worked in the shown model", async () => {
    const { commands, store, model } = setup(faceJoinDocument(), {
      stepExtra: (s) =>
        s.type === "constructionPlane"
          ? { datum: { kind: "plane", origin: { x: 0, y: 0, z: 14 }, direction: { x: 0, y: 0, z: 1 } } }
          : s.type === "sketch"
            ? { frame: { origin: { x: 0, y: 0, z: 14 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } } }
            : null,
    });
    const { feature } = okResult<{ feature: string }>(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: "14" }));
    await model.sync.refresh();
    const r = okResult<{ sketch: string }>(await commands.run("sketch.create", { constructionPlane: feature }));
    const sketch = store.getSnapshot().timeline.find((f) => f.id === r.sketch) as SketchFeature;
    expect(sketch.plane).toEqual({ kind: "construction", step: feature, up: { x: 0, y: 1, z: 0 } });
    okResult(await commands.run("sketch.finish", {}));
  });

  it("refuses a step that is no construction plane, and a plane that has not worked", async () => {
    const { commands, store } = setup(faceJoinDocument(), { stepProblem: (s) => (s.type === "constructionPlane" ? degenerate : null) });
    expect(await commands.run("sketch.create", { constructionPlane: "f2" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    // A failed plane cannot be committed by the command; put it into the document directly.
    store.commit((doc) => ({
      ...doc,
      timeline: [
        ...doc.timeline,
        { id: "f9", type: "constructionPlane", name: "Ebene1", component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 3, unit: "mm" } } },
      ],
    }));
    const before = store.getSnapshot();
    expect(await commands.run("sketch.create", { constructionPlane: "f9" })).toMatchObject({ ok: false, error: { code: "refused" } });
    expect(store.getSnapshot()).toBe(before);
  });
});

const corner = (vertex: string) => ({ kind: "bodyVertex", vertex: { body: "b1", vertex } }) as const;

describe("the commands of the point methods", () => {
  it("makes a plane through three points, as one undo step, and changes one of them", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const { feature } = okResult<{ feature: string }>(
      await commands.run("constructionPlane.create", { kind: "threePoints", point1: corner("f2:end:p1"), point2: corner("f2:end:p2"), point3: { kind: "originPoint" } }),
    );
    expect(last<ConstructionPlaneFeature>(store.getSnapshot()).definition).toEqual({ kind: "threePoints", points: [corner("f2:end:p1"), corner("f2:end:p2"), { kind: "originPoint" }] });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("constructionPlane.edit", { feature, point3: corner("f2:end:p3") }));
    expect(last<ConstructionPlaneFeature>(store.getSnapshot()).definition).toEqual({ kind: "threePoints", points: [corner("f2:end:p1"), corner("f2:end:p2"), corner("f2:end:p3")] });
    expect(undoDepth(store)).toBe(depth + 2);
  });

  it("refuses a missing point, a point on a method without points, and a reference that is never a point", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("constructionPlane.create", { kind: "threePoints", point1: corner("f2:end:p1"), point2: corner("f2:end:p2") })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "point3", code: "required" }] } },
    });
    expect(await commands.run("constructionPlane.create", { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, point1: { kind: "originPoint" } })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "point1", code: "notAllowed" }] } },
    });
    expect(await commands.run("constructionPlane.create", { kind: "threePoints", point1: { kind: "originPlane", plane: "xy" }, point2: { kind: "originPoint" }, point3: corner("f2:end:p3") })).toMatchObject({
      ok: false,
      error: { code: "invalid_params" },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("passes datum_degenerate of three points in one place on and commits nothing", async () => {
    const { commands, store } = setup(faceJoinDocument(), { stepProblem: (s) => (s.type === "constructionPlane" ? degenerate : null) });
    const before = store.getSnapshot();
    expect(await commands.run("constructionPlane.create", { kind: "threePoints", point1: { kind: "originPoint" }, point2: { kind: "originPoint" }, point3: { kind: "originPoint" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "datum_degenerate" } } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("makes an axis through two points, and changes it to a face axis; one input at a time, both points needed", async () => {
    const { commands, store } = setup();
    const { feature } = okResult<{ feature: string }>(await commands.run("constructionAxis.create", { point1: { kind: "originPoint" }, point2: corner("f2:end:p3") }));
    expect(last<ConstructionAxisFeature>(store.getSnapshot()).definition).toEqual({ kind: "twoPoints", point1: { kind: "originPoint" }, point2: corner("f2:end:p3") });
    okResult(await commands.run("constructionAxis.edit", { feature, point1: corner("f2:end:p1"), point2: corner("f2:end:p2") }));
    expect(last<ConstructionAxisFeature>(store.getSnapshot()).definition).toEqual({ kind: "twoPoints", point1: corner("f2:end:p1"), point2: corner("f2:end:p2") });
    okResult(await commands.run("constructionAxis.edit", { feature, face: { body: "b1", face: "f2:side:l1" } }));
    expect(last<ConstructionAxisFeature>(store.getSnapshot()).definition.kind).toBe("faceAxis");
    const before = store.getSnapshot();
    expect(await commands.run("constructionAxis.create", { point1: { kind: "originPoint" } })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "point2", code: "required" }] } } });
    expect(await commands.run("constructionAxis.create", { point1: { kind: "originPoint" }, point2: corner("f2:end:p1"), edge: { body: "b1", edge: "f2:lateral:p1" } })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ code: "oneInput" }] } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("makes a construction point at a corner, changes the corner, and a sketch that is open refuses it", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const { feature } = okResult<{ feature: string }>(await commands.run("constructionPoint.create", { vertex: { body: "b1", vertex: "f2:end:p3" } }));
    const made = last<ConstructionPointFeature>(store.getSnapshot());
    expect(made).toMatchObject({ id: feature, type: "constructionPoint", visible: true, component: "root", definition: { kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p3" } } });
    expect(made.name).toMatch(/\d$/);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("constructionPoint.edit", { feature, vertex: { body: "b1", vertex: "f2:end:p1" } }));
    expect(last<ConstructionPointFeature>(store.getSnapshot()).definition).toEqual({ kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p1" } });
    expect(undoDepth(store)).toBe(depth + 2);
    expect(await commands.run("constructionPoint.edit", { feature: "f1", vertex: { body: "b1", vertex: "f2:end:p1" } })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("constructionPoint.create", { vertex: { body: "", vertex: "x" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("a point can be an end of an axis made after it, and the engine's refusal of a lost corner is passed on", async () => {
    const lost: Problem = { code: "reference_lost", message: "The corner is gone (test).", refs: [] };
    const { commands, store } = setup(faceJoinDocument(), { stepProblem: (s) => (s.type === "constructionPoint" ? lost : null) });
    const before = store.getSnapshot();
    expect(await commands.run("constructionPoint.create", { vertex: { body: "b1", vertex: "f2:end:p9" } })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "reference_lost" } } } });
    expect(store.getSnapshot()).toBe(before);
    const ok = setup();
    const { feature } = okResult<{ feature: string }>(await ok.commands.run("constructionPoint.create", { vertex: { body: "b1", vertex: "f2:end:p3" } }));
    okResult(await ok.commands.run("constructionAxis.create", { point1: { kind: "originPoint" }, point2: { kind: "construction", step: feature } }));
    expect(last<ConstructionAxisFeature>(ok.store.getSnapshot()).definition).toMatchObject({ kind: "twoPoints", point2: { kind: "construction", step: feature } });
  });
});
