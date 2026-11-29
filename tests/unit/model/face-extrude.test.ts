// Face extrusions in the model layer: opening, editing (distance, direction, extent, operation, join target) with undo, the
// default join into the face's own body, values that cannot become a step, and which step failed and why. Against the
// stand-in engine of the command tests; the real engine runs the same paths in the native model contract.
import { describe, expect, it } from "vitest";
import { ZEBRA_DEFAULTS } from "../../../app/src/document/analyses.ts";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { stepFailure, stepFailures } from "../../../app/src/model/step-failures.ts";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { fakeEngine, type FakeEngineOptions } from "../commands/helpers.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function model(doc: HalfCubeDocument = faceJoinDocument(), options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const m = new HalfCubeModelImpl(engine.link, doc, {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  return { model: m, store: m.document, engine };
}

const step = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as ExtrudeFeature;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

/** faceJoinDocument plus f4: a face of b1 made into a new body b2, and optionally f5 extruding a face of b2 into b2. */
function withSecondBody(user: boolean): HalfCubeDocument {
  const doc = faceJoinDocument();
  const f4: ExtrudeFeature = {
    id: "f4",
    type: "extrude",
    name: "Extrusion3",
    component: "root",
    face: { body: "b1", face: "f2:start" },
    extent: "oneSide",
    distance: mmQ(3),
    operation: "newBody",
    body: "b2",
  };
  const f5: ExtrudeFeature = { ...f4, id: "f5", name: "Extrusion4", face: { body: "b2", face: "f4:end" }, operation: "join", body: "b2" };
  return {
    ...doc,
    components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f4", visible: true }] }],
    timeline: [...doc.timeline, f4, ...(user ? [f5] : [])],
  };
}

describe("editing a face extrusion", () => {
  it("opens with the face, no sketch, the join and its target; distance, direction and extent change in place as one undo step each", async () => {
    const { model: m, store } = model();
    const editor = m.editExtrude("f3");
    const view = editor.getView();
    expect(view).toMatchObject({ featureId: "f3", sketch: "", face: { body: "b1", face: "f2:end" }, bodyId: "b1", frame: null, profiles: null });
    expect(view.params).toEqual({ region: null, extent: "oneSide", distance: mmQ(5), operation: "join", target: "b1" });
    const before = store.changeCount;
    editor.set({ distance: mmQ(-2) }); // into the material
    expect(await editor.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ face: { body: "b1", face: "f2:end" }, distance: mmQ(-2), operation: "join", body: "b1" });
    expect(step(store.getSnapshot(), "f3").profile).toBeUndefined();
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
    expect(store.changeCount).toBe(before + 1);

    const again = m.editExtrude("f3");
    again.set({ extent: "symmetric", distance: mmQ(6) });
    expect(await again.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ extent: "symmetric", distance: mmQ(6) });

    m.undo();
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ extent: "oneSide", distance: mmQ(-2) });
    m.undo();
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ extent: "oneSide", distance: mmQ(5) });
    m.redo();
    expect(step(store.getSnapshot(), "f3").distance).toEqual(mmQ(-2));
  });

  it("ignores a region for a face input: the face stays what the step was opened with", async () => {
    const { model: m, store } = model();
    const editor = m.editExtrude("f3");
    editor.set({ region: "l1,l2,l3,l4", distance: mmQ(7) });
    expect(editor.getView().params.region).toBeNull();
    expect(await editor.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ face: { body: "b1", face: "f2:end" }, distance: mmQ(7) });
    expect(step(store.getSnapshot(), "f3").profile).toBeUndefined();
  });

  it("join to newBody makes a body record of its own, and back to join removes it with its analysis references; undo brings each state back", async () => {
    const { model: m, store } = model();
    const toNew = m.editExtrude("f3");
    toNew.set({ operation: "newBody" });
    const made = toNew.getView().bodyId;
    expect(made).not.toBe("b1");
    expect(await toNew.commit()).toEqual({ ok: true });
    let doc = store.getSnapshot();
    expect(step(doc, "f3")).toMatchObject({ operation: "newBody", body: made, face: { body: "b1", face: "f2:end" } });
    expect(doc.components[0]!.bodies.find((b) => b.id === made)).toEqual({ id: made, name: "Körper2", createdBy: "f3", visible: true });

    // A zebra on the new body: it goes with the body when the step becomes a join again.
    store.commit((d) => ({
      ...d,
      analyses: [{ id: "a1", kind: "zebra", name: "Z", visible: true, target: { kind: "faces", faces: [{ body: made, face: "f3:end" }] }, ...ZEBRA_DEFAULTS }],
    }));
    const toJoin = m.editExtrude("f3");
    expect(toJoin.getView().params).toMatchObject({ operation: "newBody", target: null });
    toJoin.set({ operation: "join" }); // a face input joins into its own body without a named target
    expect(toJoin.getView()).toMatchObject({ bodyId: "b1", params: { operation: "join", target: "b1" } });
    expect(await toJoin.commit()).toEqual({ ok: true });
    doc = store.getSnapshot();
    expect(step(doc, "f3")).toMatchObject({ operation: "join", body: "b1" });
    expect(bodyIds(doc)).toEqual(["b1"]);
    expect(doc.analyses).toBeUndefined();

    m.undo();
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", made]);
    expect(store.getSnapshot().analyses).toHaveLength(1);
    m.undo();
    m.undo();
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ operation: "join", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
  });

  it("joins into another body made before the step; a body made later is refused without a preview", async () => {
    const { model: m, store } = model(withSecondBody(false));
    const editor = m.editExtrude("f4");
    editor.set({ operation: "join", target: "b1" });
    expect(editor.getView()).toMatchObject({ bodyId: "b1" });
    expect(editor.getView().invalid).toBeUndefined();
    expect(await editor.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f4")).toMatchObject({ operation: "join", body: "b1" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);

    m.undo();
    const later = m.editExtrude("f3");
    later.set({ target: "b2" }); // b2 is made by f4, after f3
    expect(later.getView().invalid).toContain('names the body "b2" to join to, which no earlier step of the timeline creates');
    const before = store.getSnapshot();
    expect(await later.commit()).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.getSnapshot()).toBe(before);
    // Back to a valid target: the view drops the reason and the step can be committed.
    later.set({ target: "b1", distance: mmQ(4) });
    expect(later.getView().invalid).toBeUndefined();
    expect(await later.commit()).toEqual({ ok: true });
  });

  it("refuses to make a join out of a step whose body later steps build on", async () => {
    const { model: m, store } = model(withSecondBody(true));
    const editor = m.editExtrude("f4");
    editor.set({ operation: "join", target: "b1" });
    expect(editor.getView().invalid).toBe('The body "b2" of this extrusion is used by "f5"; the step cannot stop making it.');
    const before = store.getSnapshot();
    expect(await editor.commit()).toEqual({ ok: false, reason: "invalid", message: 'The body "b2" of this extrusion is used by "f5"; the step cannot stop making it.' });
    expect(store.getSnapshot()).toBe(before);
  });

  it("a sketch extrusion keeps working as before and can be joined to an earlier body", async () => {
    const doc = withSecondBody(false);
    const sketchStep = { ...step(doc, "f2"), id: "f6", name: "Extrusion5", operation: "newBody" as const, body: "b3" };
    const { model: m, store } = model({
      ...doc,
      components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b3", name: "Körper3", createdBy: "f6", visible: true }] }],
      timeline: [...doc.timeline, sketchStep],
    });
    const editor = m.editExtrude("f6");
    expect(editor.getView()).toMatchObject({ sketch: "f1", params: { region: "l1,l2,l3,l4", operation: "newBody", target: null } });
    expect(editor.getView().face).toBeUndefined();
    editor.set({ operation: "join" });
    expect(editor.getView().invalid).toBe("Choose the body to join the extrusion to.");
    editor.set({ target: "b2" });
    expect(await editor.commit()).toEqual({ ok: true });
    expect(step(store.getSnapshot(), "f6")).toMatchObject({ profile: { sketch: "f1", region: "l1,l2,l3,l4" }, operation: "join", body: "b2" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", "b2"]);
  });
});

describe("the plane of the input face", () => {
  const top = { point: { x: 30, y: 20, z: 10 }, normal: { x: 0, y: 0, z: 1 } };

  it("an edited join takes it from the step state of the shown model, and keeps it through a preview that fails", async () => {
    const { model: m } = model(faceJoinDocument(), {
      stepExtra: (s) => (s.id === "f3" && (s as unknown as ExtrudeFeature).distance.value !== 9 ? { inputPlane: top } : null),
      stepProblem: (s) => (s.id === "f3" && (s as unknown as ExtrudeFeature).distance.value === 9 ? { code: "join_disjoint", message: "x" } : null),
    });
    await flush(); // the committed model with the step states
    const editor = m.editExtrude("f3");
    expect(editor.getView().facePlane).toEqual(top);
    expect(editor.getView().frame).toBeNull();
    editor.set({ distance: mmQ(9) });
    await flush();
    expect(editor.getView().step?.problem?.code).toBe("join_disjoint");
    expect(editor.getView().facePlane).toEqual(top);
    editor.cancel();
  });

  it("is absent for a sketch input and while no answer named it", async () => {
    const { model: m } = model();
    const early = m.editExtrude("f3"); // before the first model answer
    expect(early.getView().facePlane).toBeUndefined();
    early.cancel();
    await flush();
    const sketchInput = m.editExtrude("f2");
    expect(sketchInput.getView().facePlane).toBeUndefined();
    sketchInput.cancel();
  });

  it("a preview answer brings it for a step opened before the model knew it", async () => {
    const { model: m } = model(faceJoinDocument(), { stepExtra: (s) => (s.id === "f3" ? { inputPlane: top } : null) });
    const editor = m.editExtrude("f3");
    expect(editor.getView().facePlane).toBeUndefined();
    await flush();
    await flush();
    expect(editor.getView().facePlane).toEqual(top);
    editor.cancel();
  });
});

describe("repairing a face extrusion with another face", () => {
  const lost = (name: string) => ({ code: "face_not_found" as const, message: "gone", refs: ["b1", name] });
  /** An engine that has lost the face "f2:end" for the step f3 only (an earlier change cut it into pieces). */
  const losesF2End: FakeEngineOptions = {
    stepProblem: (s) => (s.id === "f3" && (s as unknown as ExtrudeFeature).face?.face === "f2:end" ? lost("f2:end") : null),
    stepExtra: (s) => ((s as unknown as ExtrudeFeature).face?.face === "f2:start" && s.id === "f3" ? { inputPlane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 } } } : null),
  };

  it("a step whose face is gone takes another face of the body: the refusal goes, OK writes one undo step that undo takes back", async () => {
    const { model: m, store } = model(faceJoinDocument(), losesF2End);
    const editor = m.editExtrude("f3");
    await flush();
    expect(editor.getView().step).toMatchObject({ state: "error", problem: { code: "face_not_found" } });
    // Without the new face the step cannot be committed: that is what the user has to repair.
    expect(await editor.commit()).toMatchObject({ ok: false, reason: "rejected", problem: { code: "face_not_found" } });

    editor.set({ face: { body: "b1", face: "f2:start" } });
    expect(editor.getView()).toMatchObject({ face: { body: "b1", face: "f2:start" }, step: null, bodyId: "b1", params: { operation: "join", target: "b1", region: null } });
    expect(editor.getView().facePlane).toBeUndefined(); // the plane of the old face is not the new face's
    await flush();
    await flush();
    expect(editor.getView().step).toMatchObject({ state: "ok" });
    expect(editor.getView().facePlane).toMatchObject({ normal: { z: -1 } }); // the preview answer names the new face's plane

    const before = store.changeCount;
    expect(await editor.commit()).toEqual({ ok: true });
    expect(store.changeCount).toBe(before + 1);
    expect(step(store.getSnapshot(), "f3")).toMatchObject({ face: { body: "b1", face: "f2:start" }, distance: mmQ(5), operation: "join", body: "b1" });
    expect(step(store.getSnapshot(), "f3").profile).toBeUndefined();
    m.undo();
    expect(step(store.getSnapshot(), "f3").face).toEqual({ body: "b1", face: "f2:end" });
  });

  it("the same face changes nothing, and a sketch step keeps its sketch", () => {
    const { model: m } = model();
    const face = m.editExtrude("f3");
    const view = face.getView();
    face.set({ face: { body: "b1", face: "f2:end" } });
    expect(face.getView().face).toEqual(view.face);
    face.cancel();
    const sketchStep = m.editExtrude("f2");
    sketchStep.set({ face: { body: "b1", face: "f2:start" } });
    expect(sketchStep.getView().face).toBeUndefined();
    expect(sketchStep.getView().sketch).toBe("f1");
    sketchStep.cancel();
  });

  it("a join into the old face's own body follows the new face's body; a target chosen on purpose stays", () => {
    const doc = withSecondBody(false);
    const f3 = step(doc, "f3");
    const f5: ExtrudeFeature = { ...f3, id: "f5", name: "Extrusion4" };
    const { model: m } = model({ ...doc, timeline: [...doc.timeline, f5] });
    const follows = m.editExtrude("f5");
    follows.set({ face: { body: "b2", face: "f4:end" } });
    expect(follows.getView()).toMatchObject({ face: { body: "b2", face: "f4:end" }, bodyId: "b2", params: { operation: "join", target: "b2" } });
    follows.cancel();

    const stays = m.editExtrude("f5");
    stays.set({ face: { body: "b2", face: "f4:end" }, target: "b1" });
    expect(stays.getView()).toMatchObject({ face: { body: "b2", face: "f4:end" }, bodyId: "b1", params: { target: "b1" } });
    stays.cancel();
  });

  it("refuses a face of the body the step makes itself or of a body a later step makes: no preview, OK stays off", async () => {
    const { model: m, store } = model(withSecondBody(false));
    // f4 makes b2: it cannot start from a face of b2.
    const own = m.editExtrude("f4");
    own.set({ face: { body: "b2", face: "f4:end" } });
    expect(own.getView().invalid).toContain('names the body "b2", which no earlier step of the timeline creates');
    const before = store.getSnapshot();
    expect(await own.commit()).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.getSnapshot()).toBe(before);
    // Back to a face of an earlier body: valid again.
    own.set({ face: { body: "b1", face: "f2:start" } });
    expect(own.getView().invalid).toBeUndefined();
    own.cancel();
    // f3 comes before f4: b2 does not exist yet there.
    const later = m.editExtrude("f3");
    later.set({ face: { body: "b2", face: "f4:end" } });
    expect(later.getView().invalid).toContain('names the body "b2"');
    later.cancel();
  });
});

describe("a new face extrusion", () => {
  it("joins into the face's own body by default and makes no body record", async () => {
    const { model: m, store } = model();
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f3:end" }, distance: mmQ(4) });
    expect(editor.getView()).toMatchObject({ bodyId: "b1", face: { body: "b1", face: "f3:end" }, params: { operation: "join", target: "b1" } });
    expect(await editor.commit()).toEqual({ ok: true });
    const doc = store.getSnapshot();
    const added = doc.timeline.at(-1) as ExtrudeFeature;
    expect(added).toMatchObject({ type: "extrude", name: "Extrusion3", face: { body: "b1", face: "f3:end" }, operation: "join", body: "b1", distance: mmQ(4) });
    expect(bodyIds(doc)).toEqual(["b1"]);
    m.undo();
    expect(store.getSnapshot().timeline).toHaveLength(3);
  });

  it("makes a new body when asked, and refuses an unknown face body at once", async () => {
    const { model: m, store } = model();
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f2:start" }, operation: "newBody" });
    const body = editor.getView().bodyId;
    expect(body).not.toBe("b1");
    expect(await editor.commit()).toEqual({ ok: true });
    expect(store.getSnapshot().components[0]!.bodies.map((b) => [b.id, b.createdBy])).toEqual([
      ["b1", "f2"],
      [body, (store.getSnapshot().timeline.at(-1) as ExtrudeFeature).id],
    ]);
    expect(() => m.startFaceExtrude({ face: { body: "b9", face: "f2:end" } })).toThrow(/no body "b9"/);
  });
});

describe("which step failed and why", () => {
  const problem = (code: Problem["code"], refs?: string[]): Problem => ({ code, message: code, ...(refs ? { refs } : {}) });

  it("follows upstream failures to the step to fix", () => {
    const steps: StepStatus[] = [
      { featureId: "f1", state: "ok", cached: false, ms: 0 },
      { featureId: "f2", state: "error", cached: false, ms: 0, problem: problem("profile_not_found") },
      { featureId: "f3", state: "error", cached: false, ms: 0, problem: problem("upstream_failed", ["f2"]) },
      { featureId: "f4", state: "error", cached: false, ms: 0, problem: problem("upstream_failed", ["f3"]) },
      { featureId: "f5", state: "warning", cached: false, ms: 0, problem: problem("result_implausible") },
    ];
    expect(stepFailure(steps, "f1")).toBeNull();
    expect(stepFailure(steps, "f5")).toBeNull();
    expect(stepFailure(steps, "f9")).toBeNull();
    expect(stepFailure(steps, "f2")).toEqual({ featureId: "f2", problem: problem("profile_not_found"), cause: "f2", causeProblem: problem("profile_not_found") });
    expect(stepFailure(steps, "f4")).toEqual({ featureId: "f4", problem: problem("upstream_failed", ["f3"]), cause: "f2", causeProblem: problem("profile_not_found") });
    expect(stepFailures(steps).map((f) => [f.featureId, f.cause])).toEqual([
      ["f2", "f2"],
      ["f3", "f2"],
      ["f4", "f2"],
    ]);
    // A loop or a ref that is not in the answer stops at the last step that failed.
    const loop: StepStatus[] = [
      { featureId: "a", state: "error", cached: false, ms: 0, problem: problem("upstream_failed", ["b"]) },
      { featureId: "b", state: "error", cached: false, ms: 0, problem: problem("upstream_failed", ["a"]) },
      { featureId: "c", state: "error", cached: false, ms: 0, problem: problem("upstream_failed", ["zz"]) },
    ];
    expect(stepFailure(loop, "a")?.cause).toBe("b");
    expect(stepFailure(loop, "c")?.cause).toBe("c");
  });

  it("a face that a change took away reaches the model view, where tree and timeline read it", async () => {
    const lost = problem("face_not_found", ["b1", "f3:end"]);
    const { model: m } = model(withSecondBody(false), {
      stepProblem: (s) => (s.id === "f4" ? lost : null),
    });
    await flush();
    const view = m.getModelView();
    expect(view.steps.find((s) => s.featureId === "f4")).toMatchObject({ state: "error", problem: lost });
    expect(stepFailure(view.steps, "f4")).toMatchObject({ featureId: "f4", cause: "f4", problem: { code: "face_not_found" } });
    expect(stepFailure(view.steps, "f3")).toBeNull();
  });

  it("an edit whose preview the engine refuses (join_disjoint) commits nothing and names the problem", async () => {
    const { model: m, store } = model(faceJoinDocument(), {
      stepProblem: (s) => (s.id === "f3" && (s as unknown as ExtrudeFeature).distance.value === 9 ? problem("join_disjoint") : null),
    });
    const editor = m.editExtrude("f3");
    editor.set({ distance: mmQ(9) });
    const before = store.getSnapshot();
    expect(await editor.commit()).toMatchObject({ ok: false, reason: "rejected", problem: { code: "join_disjoint" } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("a new extrusion at 0 mm", () => {
  // A stand-in engine that would refuse a zero distance like the real one (extrude_zero_distance), so any request for it shows.
  const refusing: FakeEngineOptions = {
    stepProblem: (f) => ((f as { distance?: { value: number } }).distance?.value === 0 ? { code: "extrude_zero_distance", message: "The distance is 0 mm." } : null),
  };

  it("is never previewed: the engine is not asked and the view has no answer, no error, nothing pending", async () => {
    const { model: m } = model(faceJoinDocument(), refusing);
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f3:end" }, distance: mmQ(0) });
    await flush();
    await flush();
    expect(editor.getView()).toMatchObject({ pending: false, step: null });
    expect(editor.getView().error).toBeUndefined();
    editor.set({ distance: mmQ(4) });
    await flush();
    expect(editor.getView().step).toMatchObject({ state: "ok" });
    editor.set({ distance: mmQ(0) });
    expect(editor.getView()).toMatchObject({ pending: false, step: null });
    editor.cancel();
  });

  it("cannot be committed: nothing changes in the document", async () => {
    const { model: m, store } = model(faceJoinDocument(), refusing);
    const before = store.getSnapshot();
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f3:end" }, distance: mmQ(0) });
    expect(await editor.commit()).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("0 mm") });
    expect(store.getSnapshot()).toBe(before);
    editor.cancel();
  });

  it("the same for a sketch area", async () => {
    const { model: m, store } = model(faceJoinDocument(), refusing);
    const before = store.getSnapshot();
    const editor = m.startExtrude({ sketch: "f1", region: "l1,l2,l3,l4", distance: mmQ(0) });
    await flush();
    expect(editor.getView()).toMatchObject({ pending: false, step: null });
    expect(await editor.commit()).toMatchObject({ ok: false, reason: "invalid" });
    expect(store.getSnapshot()).toBe(before);
    editor.cancel();
  });
});
