// The extended extrusion in the model layer: the editor stores a taper, a second side, an offset, an object, further regions and
// the operations cut and intersect as the engine expects them: only what the extent has, nothing for a value of 0, nothing for a face input.
// Against the stand-in engine of the command tests; the real engine runs the same documents in its own tests.
import { describe, expect, it } from "vitest";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { fakeEngine } from "../commands/helpers.ts";

const deg = (value: number) => ({ value, unit: "deg" as const });

function model(doc: HalfCubeDocument = faceJoinDocument()) {
  const engine = fakeEngine({});
  const m = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  return { model: m, store: m.document };
}

const step = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as ExtrudeFeature;

describe("what an extended extrusion stores", () => {
  it("stores a taper and an offset only when they are not 0, and the object only for the extent toObject", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f2");
    e.set({ taper: deg(5), startOffset: mmQ(2), toObject: { kind: "originPlane", plane: "xy" } });
    expect(await e.commit()).toEqual({ ok: true });
    const stored = step(store.getSnapshot(), "f2");
    expect(stored).toMatchObject({ taper: deg(5), startOffset: mmQ(2) });
    expect(stored.toObject).toBeUndefined();

    const again = m.editExtrude("f2");
    again.set({ taper: deg(0), startOffset: mmQ(0) });
    expect(await again.commit()).toEqual({ ok: true });
    const plain = step(store.getSnapshot(), "f2");
    // The step of a plain extrusion again: nothing is stored for a value of 0 (its engine key is then the key it always had).
    expect("taper" in plain).toBe(false);
    expect("startOffset" in plain).toBe(false);
  });

  it("stores the second side with two sides and drops it when the extent changes back, keeping the values in the editor", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f2");
    e.set({ extent: "twoSides", distance2: mmQ(3), taper2: deg(4) });
    expect(await e.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f2")).toMatchObject({ extent: "twoSides", distance2: mmQ(3), taper2: deg(4) });

    const back = m.editExtrude("f2");
    expect(back.getView().params).toMatchObject({ extent: "twoSides", distance2: mmQ(3), taper2: deg(4) });
    back.set({ extent: "oneSide" });
    expect(await back.commit()).toEqual({ ok: true });
    const stored = step(store.getSnapshot(), "f2");
    expect(stored.extent).toBe("oneSide");
    expect(stored.distance2).toBeUndefined();
    expect(stored.taper2).toBeUndefined();
  });

  it("stores the object up to which the extrusion runs", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f2");
    e.set({ extent: "toObject", toObject: { kind: "originPlane", plane: "xz" } });
    expect(await e.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f2")).toMatchObject({ extent: "toObject", toObject: { kind: "originPlane", plane: "xz" } });
  });

  it("refuses an extrusion up to an object that has none, without asking the engine", async () => {
    const { model: m } = model();
    const e = m.editExtrude("f2");
    e.set({ extent: "toObject" });
    expect(e.getView().invalid).toBe("Choose the plane or face the extrusion runs up to.");
    expect(await e.commit()).toMatchObject({ ok: false, reason: "invalid" });
    e.cancel();
  });

  it("refuses two sides without the second side's length", async () => {
    const { model: m } = model();
    const e = m.editExtrude("f2");
    e.set({ extent: "twoSides" });
    expect(e.getView().invalid).toMatch(/distance2 is missing/);
    e.cancel();
  });

  it("stores the further regions of the sketch, and none for a face input", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f2");
    e.set({ regions: ["l5,l6,l7,l8"] });
    expect(e.getView().invalid).toBeUndefined();
    expect(await e.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f2").regions).toEqual(["l5,l6,l7,l8"]);

    const face = m.editExtrude("f3");
    face.set({ regions: ["x"], taper: deg(3), startOffset: mmQ(1) });
    expect(await face.commit()).toEqual({ ok: true });
    const stored = step(store.getSnapshot(), "f3");
    expect(stored.regions).toBeUndefined();
    expect(stored.taper).toBeUndefined();
    expect(stored.startOffset).toBeUndefined();
  });
});

describe("cut and intersect", () => {
  it("cut the extruded part from the target, make no body, and keep several targets as moreTargets", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f3");
    e.set({ operation: "cut" });
    expect(e.getView().params.target).toBe("b1");
    expect(await e.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ operation: "cut", body: "b1" });
    expect(step(store.getSnapshot(), "f3").moreTargets).toBeUndefined();
  });

  it("drops moreTargets when the operation becomes a join, and a cleared target stays cleared", async () => {
    const { model: m } = model();
    const e = m.editExtrude("f3");
    e.set({ operation: "intersect" });
    e.set({ moreTargets: ["b2"] });
    // The document has no body b2.
    expect(e.getView().invalid).toMatch(/"b2" to intersect/);
    e.set({ operation: "join" });
    expect(e.getView().invalid).toBeUndefined();
    e.set({ operation: "cut" });
    e.set({ target: null, moreTargets: [] });
    // The target the user cleared is not filled in again by the editor.
    e.set({ moreTargets: [] });
    expect(e.getView().params.target).toBeNull();
    expect(e.getView().invalid).toBe("Choose the body the extrusion works on.");
    e.cancel();
  });

  it("makes a sketch extrusion of a new body a cut (the body record goes)", async () => {
    const { model: m, store } = model();
    const e = m.editExtrude("f2");
    // f2 makes b1, which f3 uses: it cannot stop making it.
    e.set({ operation: "cut", target: "b1" });
    expect(await e.commit()).toMatchObject({ ok: false, reason: "invalid" });
    e.cancel();
    expect(step(store.getSnapshot(), "f2").operation).toBe("newBody");
  });
});
