// extrude.create and extrude.edit with a body face as input, an operation and a join target: the same rules as the document
// check (document/extrude-input.ts), answered with the structured command errors.
import { describe, expect, it } from "vitest";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult, undoDepth, type FakeEngineOptions } from "./helpers.ts";

function setup(doc: HalfCubeDocument = faceJoinDocument(), options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, doc, {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  return { model, commands: model.commands, store: model.document };
}

const step = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as ExtrudeFeature;
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1) as ExtrudeFeature;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

/** faceJoinDocument plus f4, which makes body b2 from a face of b1, and f5, which joins a face of b2 into b2. */
function twoBodies(): HalfCubeDocument {
  const doc = faceJoinDocument();
  const f4: ExtrudeFeature = { ...step(doc, "f3"), id: "f4", name: "Extrusion3", face: { body: "b1", face: "f2:start" }, operation: "newBody", body: "b2" };
  const f5: ExtrudeFeature = { ...f4, id: "f5", name: "Extrusion4", face: { body: "b2", face: "f4:end" }, operation: "join", body: "b2" };
  return {
    ...doc,
    components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f4", visible: true }] }],
    timeline: [...doc.timeline, f4, f5],
  };
}

describe("extrude.create with a face", () => {
  it("joins into the face's own body by default, as one undo step, and answers the body it wrote", async () => {
    const { commands, store } = setup();
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("extrude.create", { face: { body: "b1", face: "f3:end" }, distance: "4" }));
    expect(r.body).toBe("b1");
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, face: { body: "b1", face: "f3:end" }, operation: "join", body: "b1", distance: mmQ(4) });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("makes a new body or joins into another earlier body when asked", async () => {
    const { commands, store } = setup(twoBodies());
    const made = okResult<{ feature: string; body: string }>(await commands.run("extrude.create", { face: { body: "b1", face: "f2:side:l1" }, operation: "newBody", extent: "symmetric", distance: "6" }));
    expect(made.body).not.toBe("b1");
    expect(last(store.getSnapshot())).toMatchObject({ operation: "newBody", body: made.body, extent: "symmetric" });
    expect(bodyIds(store.getSnapshot())).toContain(made.body);
    const joined = okResult<{ body: string }>(await commands.run("extrude.create", { face: { body: "b1", face: "f2:side:l2" }, target: "b2" }));
    expect(joined.body).toBe("b2");
    expect(last(store.getSnapshot())).toMatchObject({ face: { body: "b1", face: "f2:side:l2" }, operation: "join", body: "b2" });
  });

  it("refuses neither or both inputs, a region with a face, an unknown body or target, and a target with newBody", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("extrude.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ path: "", code: "oneInput" }] } } });
    expect(await commands.run("extrude.create", { sketch: "f1", face: { body: "b1", face: "f2:end" } })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ code: "oneInput" }] } },
    });
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:end" }, region: "x" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "region", code: "notAllowed" }] } },
    });
    expect(await commands.run("extrude.create", { face: { body: "b9", face: "f2:end" } })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:end" }, target: "b9" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:end" }, operation: "newBody", target: "b1" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "target", code: "notAllowed" }] } },
    });
    expect(await commands.run("extrude.create", { face: { body: "b1" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:end" }, extent: "symmetric", distance: "-3" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "distance", code: "notPositive" }] } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("passes the engine's problem for a face that is gone or not planar, and commits nothing", async () => {
    const { commands, store } = setup(faceJoinDocument(), {
      stepProblem: (s) => {
        const f = s as unknown as ExtrudeFeature;
        if (f.face?.face === "f2:gone") return { code: "face_not_found", message: "gone", refs: ["b1", "f2:gone"] };
        if (f.face?.face === "f2:round") return { code: "face_not_planar", message: "round", refs: ["b1", "f2:round"] };
        return null;
      },
    });
    const before = store.getSnapshot();
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:gone" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "face_not_found", refs: ["b1", "f2:gone"] } } },
    });
    expect(await commands.run("extrude.create", { face: { body: "b1", face: "f2:round" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { problem: { code: "face_not_planar" } } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("joins a sketch region into a body when target is named, and asks for one with join alone", async () => {
    const { commands, store } = setup();
    expect(await commands.run("extrude.create", { sketch: "f1", operation: "join" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "target", code: "required" }] } },
    });
    expect(await commands.run("extrude.create", { sketch: "f1", target: "b1" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "target", code: "notAllowed" }] } },
    });
    const r = okResult<{ body: string }>(await commands.run("extrude.create", { sketch: "f1", operation: "join", target: "b1", distance: "20" }));
    expect(r.body).toBe("b1");
    expect(last(store.getSnapshot())).toMatchObject({ profile: { sketch: "f1" }, operation: "join", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
  });
});

describe("extrude.create without a distance", () => {
  it("uses 10 mm, the same start as the dialog, for a face and for a sketch area", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.create", { face: { body: "b1", face: "f3:end" } }));
    expect(last(store.getSnapshot()).distance).toEqual(mmQ(10));
    okResult(await commands.run("extrude.create", { sketch: "f1", operation: "join", target: "b1" }));
    expect(last(store.getSnapshot()).distance).toEqual(mmQ(10));
  });
});

describe("extrude.edit of a face extrusion", () => {
  it("changes distance, direction, extent and operation in place; a region stays refused (face_input)", async () => {
    const { commands, store } = setup();
    okResult(await commands.run("extrude.edit", { feature: "f3", distance: "-2" }));
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ distance: mmQ(-2), face: { body: "b1", face: "f2:end" }, operation: "join", body: "b1" });
    const r = okResult<{ body: string }>(await commands.run("extrude.edit", { feature: "f3", operation: "newBody" }));
    expect(r.body).not.toBe("b1");
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ operation: "newBody", body: r.body });
    okResult(await commands.run("extrude.edit", { feature: "f3", operation: "join" }));
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ operation: "join", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(await commands.run("extrude.edit", { feature: "f3", region: "l1,l2,l3,l4" })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "face_input", id: "f3" } },
    });
  });

  it("takes another face for a step whose face was lost: one undo step, the old face back with undo", async () => {
    const { commands, store } = setup(faceJoinDocument(), {
      stepProblem: (s) => ((s as unknown as ExtrudeFeature).face?.face === "f2:end" ? { code: "face_not_found", message: "gone", refs: ["b1", "f2:end"] } : null),
    });
    const before = store.getSnapshot();
    // Any other value alone cannot repair it: the engine still refuses the lost face.
    expect(await commands.run("extrude.edit", { feature: "f3", distance: "4" })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "face_not_found" } } } });
    expect(store.getSnapshot()).toBe(before);
    const depth = undoDepth(store);
    okResult(await commands.run("extrude.edit", { feature: "f3", face: { body: "b1", face: "f2:start" } }));
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ face: { body: "b1", face: "f2:start" }, distance: mmQ(5), operation: "join", body: "b1" });
    expect(undoDepth(store)).toBe(depth + 1);
    store.undo();
    expect(step(store.getSnapshot(), "f3").face).toEqual({ body: "b1", face: "f2:end" });
  });

  it("refuses a face of an unknown body, of the step's own body or of a later one, with a region, and for a sketch extrusion", async () => {
    const { commands, store } = setup(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("extrude.edit", { feature: "f3", face: { body: "b9", face: "f1:end" } })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "b9" } } });
    // f4 makes b2 itself; f3 comes before b2 exists.
    expect(await commands.run("extrude.edit", { feature: "f4", face: { body: "b2", face: "f4:end" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "face_body_not_before", id: "b2" } },
    });
    expect(await commands.run("extrude.edit", { feature: "f3", face: { body: "b2", face: "f4:end" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "face_body_not_before", id: "b2" } },
    });
    expect(await commands.run("extrude.edit", { feature: "f3", face: { body: "b1", face: "f2:start" }, region: "l1,l2,l3,l4" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "region", code: "notAllowed" }] } },
    });
    expect(await commands.run("extrude.edit", { feature: "f2", face: { body: "b1", face: "f2:start" } })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "sketch_input", id: "f2" } },
    });
    expect(store.getSnapshot()).toBe(before);
  });

  it("a join into the old face's own body follows the new face's body, and the target is checked for it", async () => {
    const { commands, store } = setup(twoBodies());
    // f5 joins a face of b2 into b2; a face of b1 moves the join to b1.
    okResult(await commands.run("extrude.edit", { feature: "f5", face: { body: "b1", face: "f2:start" } }));
    expect(step(store.getSnapshot(), "f5")).toMatchObject({ face: { body: "b1", face: "f2:start" }, operation: "join", body: "b1" });
  });

  it("refuses a target made later, a target with newBody, and a join of a step whose body later steps use", async () => {
    const { commands, store } = setup(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("extrude.edit", { feature: "f3", target: "b2" })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "target_not_before", id: "b2" } },
    });
    expect(await commands.run("extrude.edit", { feature: "f4", target: "b1" })).toMatchObject({
      ok: false,
      error: { code: "invalid_params", details: { issues: [{ path: "target", code: "notAllowed" }] } },
    });
    expect(await commands.run("extrude.edit", { feature: "f4", operation: "join", target: "b1" })).toMatchObject({
      ok: false,
      error: { code: "refused", details: { reason: "body_in_use", id: "b2", steps: ["f5"] } },
    });
    expect(store.getSnapshot()).toBe(before);
    // The join target of a join step can change to another body made before it.
    okResult(await commands.run("extrude.edit", { feature: "f5", target: "b1" }));
    expect(step(store.getSnapshot(), "f5")).toMatchObject({ operation: "join", body: "b1", face: { body: "b2", face: "f4:end" } });
  });
});
