// Sketches on a planar body face in the model layer: opening one on the frame and projected edges of the shown model (recorded
// engine answers), starting one on a face of the shown body, choosing the plane again as one undo step, a lost face, and the
// default join of a region into the face's body. Requests the recordings do not cover go to the stand-in engine of the command
// tests, which answers a face sketch with the frame and projected edges of the box's top face.
import { describe, expect, it } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import type { SketchFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { EMPTY_PROJECTED, SketchPlaneError, originSketchFrame, sketchPlaneKey, sketchPlaneState, solvePlaneOf } from "../../../app/src/model/sketch-frames.ts";
import { samePlaneInput } from "../../../app/src/model/model-sync.ts";
import { document, faceBoundSketch, faceDisc, faceJoinDocument, faceSketchDocument, mmQ, rectangle, topFaceFrame, topFaceProjected } from "../../fixtures/engine/cases.ts";
import { mixedEngine } from "../commands/helpers.ts";
import { ProfileCatalogue, followFinishedSketches } from "../../../app/src/screens/main/profile-catalogue.ts";
import { needsNewFace } from "../../../app/src/screens/main/sketch-plane-pick.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function model(doc: HalfCubeDocument) {
  const { link, sent } = mixedEngine();
  const m = new HalfCubeModelImpl(link, doc, {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  return { model: m, store: m.document, sent };
}

/** Waits until the shown model has steps and knows the plane of every face sketch (the answer for the current document). */
async function settled(m: HalfCubeModelImpl): Promise<void> {
  for (let i = 0; i < 50; i++) {
    await flush();
    const sketches = m.document.getSnapshot().timeline.filter((f) => f.type === "sketch");
    if (m.getModelView().steps.length > 0 && sketches.every((f) => m.sketchPlane(f.id)?.state !== "pending")) return;
  }
  throw new Error("The shown model did not settle.");
}

const sketchOf = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as SketchFeature;
const solves = (sent: { command: CommandInput }[]) => sent.map((s) => s.command).filter((c): c is Extract<CommandInput, { type: "sketch.solve" }> => c.type === "sketch.solve");

describe("opening a sketch on a body face", () => {
  it("opens on the frame and projected edges of the recorded rebuild, and every solve carries both unchanged", async () => {
    const { model: m, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    expect(m.sketchPlane("f5")).toEqual({ state: "resolved", frame: topFaceFrame, projected: topFaceProjected });
    const editor = await m.editSketch("f5");
    const view = editor.getView();
    expect(view.plane).toEqual(sketchOf(faceSketchDocument(faceDisc()), "f5").plane);
    expect(view.frame).toEqual(topFaceFrame);
    expect(view.projected).toEqual(topFaceProjected);
    // The region of the face around the circle has the four projected edges as its outer loop.
    expect(view.profiles.map((p) => p.key)).toEqual(["@edge:f2:end:l1,@edge:f2:end:l2,@edge:f2:end:l3,@edge:f2:end:l4|c5", "c5"]);
    const solve = solves(sent).at(-1)!;
    expect(solve.frame).toEqual(topFaceFrame);
    expect(solve.projected).toEqual(topFaceProjected);
    // The model.sync and the first solve came from the real engine's recordings.
    expect(sent.filter((s) => s.recorded).map((s) => s.command.type)).toEqual(expect.arrayContaining(["model.sync", "sketch.solve"]));
    await editor.finish();
  });

  it("never sends a frame or projected edges for a sketch on an origin plane", async () => {
    const { model: m, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    const editor = await m.editSketch("f1");
    expect(editor.getView().projected).toBeUndefined();
    for (const s of solves(sent)) {
      expect(s.frame).toBeUndefined();
      expect(s.projected).toBeUndefined();
    }
    await editor.finish();
  });

  it("refuses to open a sketch whose face an earlier step removed, naming the engine's problem", async () => {
    const lost = faceSketchDocument(faceDisc(), { region: "c5", before: [faceJoinDocument().timeline[2]!] });
    const { model: m } = model(lost);
    await settled(m);
    const state = m.sketchPlane("f5");
    expect(state).toMatchObject({ state: "failed", problem: { code: "reference_lost", refs: ["b1", "f2:end"], reference: { step: "f5", field: "plane.face", kind: "face", body: "b1", name: "f2:end" } } });
    // The window opens the choice of another plane for it instead of failing.
    expect(needsNewFace(state)).toBe(true);
    const error = await m.editSketch("f5").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SketchPlaneError);
    expect((error as SketchPlaneError).problem?.code).toBe("reference_lost");
    // The regions of the lost sketch are not asked for either.
    await expect(m.sketchProfiles(sketchOf(lost, "f5"))).rejects.toBeInstanceOf(SketchPlaneError);
    // Nothing stays held: the model follows the next change.
    expect(m.sketchPlane("f1")).toMatchObject({ state: "resolved" });
  });
});

describe("starting a sketch on a body face", () => {
  it("creates the sketch with the face and the up direction of the rule and opens it on the frame of the rebuild", async () => {
    const { model: m, store, sent } = model(document(rectangle(3)));
    await settled(m);
    const editor = await m.startSketch({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l1" } });
    const id = editor.getView().sketchId;
    // The front side (-Y): v points up the face.
    expect(sketchOf(store.getSnapshot(), id).plane).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l1" }, up: { x: 0, y: 0, z: 1 } });
    expect(editor.getView().projected).toEqual(topFaceProjected);
    expect(solves(sent).at(-1)!.frame).toEqual(topFaceFrame);
    await editor.finish();
  });

  it("refuses a face the shown model does not have, or a body made later, and creates nothing", async () => {
    const { model: m, store } = model(document(rectangle(3)));
    await settled(m);
    const before = store.changeCount;
    const missing = await m.startSketch({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l9" } }).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(SketchPlaneError);
    expect((missing as SketchPlaneError).problem).toMatchObject({ code: "face_not_found", refs: ["b1", "f2:side:l9"] });
    await expect(m.startSketch({ kind: "bodyFace", face: { body: "b9", face: "f2:end" } })).rejects.toThrow(/no body "b9"/);
    expect(store.changeCount).toBe(before);
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2"]);
  });
});

describe("choosing the plane of a sketch again", () => {
  it("moves a sketch from an origin plane onto a face and back, one undo step each; its 2D geometry stays", async () => {
    const { model: m, store } = model(document(rectangle(3)));
    await settled(m);
    const geometry = sketchOf(store.getSnapshot(), "f1").sketch;
    // The box is made from f1, so f1 cannot lie on it: the face is refused, nothing changes.
    expect(() => m.setSketchPlane("f1", { kind: "bodyFace", face: { body: "b1", face: "f2:end" } })).toThrow(SketchPlaneError);
    const before = store.changeCount;
    expect(m.setSketchPlane("f1", "xz")).toEqual({ ok: true });
    expect(sketchOf(store.getSnapshot(), "f1").plane).toEqual({ kind: "originPlane", plane: "xz" });
    expect(sketchOf(store.getSnapshot(), "f1").sketch).toBe(geometry);
    expect(store.changeCount).toBe(before + 1);
    expect(m.undo()).toBe(true);
    expect(sketchOf(store.getSnapshot(), "f1").plane).toEqual({ kind: "originPlane", plane: "xy" });
  });

  it("moves a face sketch onto another face of the shown body and refuses it while the sketch is open", async () => {
    const { model: m, store } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    // The shown model of this recording has the box with its faces.
    expect(m.setSketchPlane("f5", { kind: "bodyFace", face: { body: "b1", face: "f2:side:l2" } })).toEqual({ ok: true });
    expect(sketchOf(store.getSnapshot(), "f5").plane).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l2" }, up: { x: 0, y: 0, z: 1 } });
    expect(sketchOf(store.getSnapshot(), "f5").sketch).toEqual(faceDisc());
    m.undo();
    await settled(m);
    const editor = await m.editSketch("f5");
    expect(m.setSketchPlane("f5", "xy")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/is open/) });
    await editor.finish();
    expect(m.setSketchPlane("f5", "xy")).toEqual({ ok: true });
  });
});

describe("extruding a region of a face sketch", () => {
  it("joins into the body of the face by default", async () => {
    const { model: m, store } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    const editor = m.startExtrude({ sketch: "f5", region: "c5" });
    expect(editor.getView().params).toMatchObject({ region: "c5", operation: "join", target: "b1" });
    expect(await editor.commit()).toEqual({ ok: true });
    const step = store.getSnapshot().timeline.at(-1)!;
    expect(step).toMatchObject({ type: "extrude", profile: { sketch: "f5", region: "c5" }, operation: "join", body: "b1" });
    // A join makes no body record of its own.
    expect(store.getSnapshot().components[0]!.bodies.map((b) => b.id)).toEqual(["b1"]);
  });
});

describe("where a sketch lies, from the step states", () => {
  const face = sketchOf(faceSketchDocument(faceDisc()), "f5");
  const origin = sketchOf(faceSketchDocument(faceDisc()), "f1");
  const turned: Problem = { code: "sketch_plane_turned", message: "turned (test)" };

  it("an origin plane is always resolved, without projected geometry or anything to send", () => {
    const state = sketchPlaneState(origin, null);
    expect(state).toEqual({ state: "resolved", frame: originSketchFrame("xy"), projected: null });
    expect(solvePlaneOf(origin, state as Extract<typeof state, { state: "resolved" }>)).toEqual({});
    expect(originSketchFrame("xz").normal).toEqual({ x: 0, y: -1, z: 0 });
    expect(originSketchFrame("yz").normal).toEqual({ x: 1, y: 0, z: 0 });
  });

  it("a face sketch is pending without its step, resolved with the frame (and a warning), failed without it", () => {
    expect(sketchPlaneState(face, null)).toEqual({ state: "pending" });
    expect(sketchPlaneState(face, [{ featureId: "f1", state: "ok", cached: false, ms: 0 }])).toEqual({ state: "pending" });
    const warned = sketchPlaneState(face, [{ featureId: "f5", state: "warning", cached: false, ms: 0, problem: turned, frame: topFaceFrame }]);
    expect(warned).toEqual({ state: "resolved", frame: topFaceFrame, projected: EMPTY_PROJECTED, warning: turned });
    expect(solvePlaneOf(face, warned as Extract<typeof warned, { state: "resolved" }>)).toEqual({ frame: topFaceFrame, projected: EMPTY_PROJECTED });
    const lost: Problem = { code: "face_not_planar", message: "not planar (test)", refs: ["b1", "f2:end"] };
    expect(sketchPlaneState(face, [{ featureId: "f5", state: "error", cached: false, ms: 0, problem: lost }])).toEqual({ state: "failed", problem: lost });
  });

  it("a sketch on a construction plane is told like a face sketch: its frame comes from the step, and sketch.solve carries it", () => {
    const onPlane: SketchFeature = { ...face, id: "f8", plane: { kind: "construction", step: "f7", up: { x: 0, y: 1, z: 0 } } };
    expect(sketchPlaneState(onPlane, null)).toEqual({ state: "pending" });
    const resolved = sketchPlaneState(onPlane, [{ featureId: "f8", state: "ok", cached: false, ms: 0, frame: topFaceFrame }]);
    expect(resolved).toEqual({ state: "resolved", frame: topFaceFrame, projected: EMPTY_PROJECTED });
    expect(solvePlaneOf(onPlane, resolved as Extract<typeof resolved, { state: "resolved" }>)).toEqual({ frame: topFaceFrame, projected: EMPTY_PROJECTED });
    // Without a frame the problem of the step is told, or one that names the construction step the plane stands on.
    const failed = sketchPlaneState(onPlane, [{ featureId: "f8", state: "error", cached: false, ms: 0 }]);
    expect(failed).toMatchObject({ state: "failed", problem: { refs: ["f7"] } });
    // Its key is that of a face sketch: what it is solved on, never the plane's name.
    expect(sketchPlaneKey(onPlane, { state: "resolved", frame: topFaceFrame, projected: topFaceProjected })).toBe(JSON.stringify([topFaceFrame, topFaceProjected]));
  });

  it("the key of what a sketch is solved on changes with the frame and the projected edges only", () => {
    const a = sketchPlaneKey(face, { state: "resolved", frame: topFaceFrame, projected: topFaceProjected });
    expect(sketchPlaneKey(face, { state: "resolved", frame: topFaceFrame, projected: topFaceProjected })).toBe(a);
    expect(sketchPlaneKey(face, { state: "resolved", frame: { ...topFaceFrame, origin: { x: 0, y: 0, z: 15 } }, projected: topFaceProjected })).not.toBe(a);
    expect(sketchPlaneKey(face, { state: "pending" })).toBe("pending");
    expect(sketchPlaneKey(origin, { state: "pending" })).toBe("xy");
  });
});

describe("the plane of a finished face sketch right after it changed (the key E)", () => {
  it("is known at once after finishing: its regions are solved on the frame without a new rebuild", async () => {
    const { model: m, store, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    const editor = await m.editSketch("f5");
    expect((await editor.addCircle({ x: 40, y: 20 }, { value: 6, unit: "mm" })).ok).toBe(true);
    await editor.finish();
    // The release starts a rebuild; the plane does not wait for it (the steps before the sketch are the same).
    expect(m.getModelView().pending).toBe(true);
    expect(m.sketchPlane("f5")).toMatchObject({ state: "resolved", frame: topFaceFrame });
    const syncs = sent.filter((s) => s.command.type === "model.sync").length;
    const regions = await m.sketchProfiles(sketchOf(store.getSnapshot(), "f5"));
    expect(regions.profiles.length).toBeGreaterThan(0);
    expect(sent.filter((s) => s.command.type === "model.sync").length).toBe(syncs);
    const last = solves(sent).at(-1)!;
    expect(last.frame).toEqual(topFaceFrame);
    expect(last.projected).toEqual(topFaceProjected);
  });

  it("waits for the rebuild on its way when a step before the sketch changed, and asks no second time", async () => {
    const { model: m, store, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    store.commit((doc) => longerBox(doc, 12));
    expect(m.sketchPlane("f5")).toEqual({ state: "pending" });
    const syncs = sent.filter((s) => s.command.type === "model.sync").length;
    const regions = await m.sketchProfiles(sketchOf(store.getSnapshot(), "f5"));
    expect(regions.profiles.length).toBeGreaterThan(0);
    expect(sent.filter((s) => s.command.type === "model.sync").length).toBe(syncs);
    expect(m.sketchPlane("f5")).toMatchObject({ state: "resolved" });
  });

  it("an extrusion of the sketch started right after finishing loads its regions instead of failing", async () => {
    const { model: m, store } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    const editor = await m.editSketch("f5");
    await editor.finish();
    store.commit((doc) => longerBox(doc, 11));
    const extrude = m.startExtrude({ sketch: "f5", region: "c5" });
    for (let i = 0; i < 20 && extrude.getView().profiles === null; i++) await flush();
    expect(extrude.getView().error).toBeUndefined();
    expect(extrude.getView().profiles?.map((p) => p.key)).toContain("c5");
    extrude.cancel();
  });
});

describe("while a sketch is open nothing rebuilds the model", () => {
  const syncCount = (sent: { command: CommandInput }[]) => sent.filter((s) => s.command.type === "model.sync").length;

  it("an edit of an earlier sketch sends no model.sync; a later face sketch keeps its plane and its regions until the sketch is finished", async () => {
    const { model: m, store, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    // The catalogue of regions follows the document as the main window does (hooks.ts, useProfileCatalogue).
    const catalogue = new ProfileCatalogue((f) => m.sketchProfiles(f));
    let open: string | null = null;
    const follow = () => followFinishedSketches(catalogue, store.getSnapshot(), open, true, (id) => m.sketchPlane(id));
    const unfollow = store.subscribe(follow);
    follow();
    for (let i = 0; i < 20 && !catalogue.getSnapshot().some((e) => e.sketchId === "f5"); i++) await flush();
    expect(catalogue.getSnapshot().map((e) => e.sketchId)).toContain("f5");

    open = "f1";
    const editor = await m.editSketch("f1");
    follow();
    const before = syncCount(sent);
    expect((await editor.addCircle({ x: 1.5, y: 1 }, { value: 0.5, unit: "mm" })).ok).toBe(true);
    for (let i = 0; i < 10; i++) await flush();
    expect(syncCount(sent), "no model.sync while the sketch is open").toBe(before);
    expect(m.sketchPlane("f5")).toMatchObject({ state: "resolved", frame: topFaceFrame });
    expect(catalogue.getSnapshot().map((e) => e.sketchId), "the regions of the later face sketch stay").toContain("f5");

    open = null;
    await editor.finish();
    await settled(m);
    // Finished: the model is rebuilt once and the later sketch's plane comes from that answer.
    expect(syncCount(sent)).toBe(before + 1);
    expect(m.sketchPlane("f5")).toMatchObject({ state: "resolved", frame: topFaceFrame });
    unfollow();
  });

  it("opening a face sketch asks for its frame before the hold, so a held model never sends", async () => {
    const { model: m, store, sent } = model(faceSketchDocument(faceDisc()));
    await settled(m);
    store.commit((doc) => longerBox(doc, 12));
    const editor = await m.editSketch("f5");
    expect(editor.getView().frame).toEqual(topFaceFrame);
    const held = syncCount(sent);
    expect(await m.sync.refresh()).toEqual({ kind: "superseded" });
    expect(await m.sync.waitPlaneSteps("f5")).not.toBeNull();
    expect(syncCount(sent)).toBe(held);
    await editor.finish();
  });
});

/** The document with the box (f2) extruded to another height: a change before the face sketch. */
function longerBox(doc: HalfCubeDocument, height: number): HalfCubeDocument {
  return { ...doc, timeline: doc.timeline.map((f) => (f.id === "f2" && f.type === "extrude" ? { ...f, distance: mmQ(height) } : f)) };
}

describe("samePlaneInput", () => {
  const doc = faceSketchDocument(faceDisc());
  const withSketch = (d: HalfCubeDocument, change: (f: SketchFeature) => SketchFeature): HalfCubeDocument => ({
    ...d,
    timeline: d.timeline.map((f) => (f.id === "f5" && f.type === "sketch" ? change(f) : f)),
  });

  it("ignores the own geometry of the sketch, later steps and display-only fields", () => {
    expect(samePlaneInput(doc, withSketch(doc, (f) => ({ ...f, sketch: faceBoundSketch() })), "f5")).toBe(true);
    expect(samePlaneInput(doc, faceSketchDocument(faceDisc(), { region: "c5" }), "f5")).toBe(true);
    expect(samePlaneInput(doc, { ...doc, views: [] }, "f5")).toBe(true);
    expect(samePlaneInput(doc, { ...doc, nextParameter: 7 }, "f5")).toBe(true);
  });

  it("sees a changed step before the sketch, a changed plane, changed parameters and a missing sketch", () => {
    expect(samePlaneInput(doc, longerBox(doc, 12), "f5")).toBe(false);
    expect(samePlaneInput(doc, withSketch(doc, (f) => ({ ...f, plane: { kind: "originPlane", plane: "xy" } })), "f5")).toBe(false);
    expect(samePlaneInput(doc, { ...doc, parameters: [...doc.parameters, doc.parameters[0] ?? ({ name: "B" } as never)] }, "f5")).toBe(false);
    expect(samePlaneInput(doc, doc, "f9")).toBe(false);
  });
});
