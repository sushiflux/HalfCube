// sketch.create with a body face, sketch.setPlane, sketch.edit of a sketch whose face is lost, and extrude.create of a region of a
// face sketch: recorded engine answers where they exist, the stand-in engine for the rest (mixedEngine).
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { document, faceDisc, faceJoinDocument, faceSketchDocument, rectangle, topFaceProjected } from "../../fixtures/engine/cases.ts";
import { refusalOfAnswer } from "../../../app/src/screens/main/sketch-plane-pick.ts";
import { mixedEngine, okResult, undoDepth } from "./helpers.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function setup(doc: HalfCubeDocument) {
  const engine = mixedEngine();
  const model = new HalfCubeModelImpl(engine.link, doc, {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  // The shown model must have the body before a face of it can be picked.
  for (let i = 0; i < 50 && model.getModelView().steps.length === 0; i++) await flush();
  return { model, commands: model.commands, store: model.document, sent: engine.sent };
}

const sketchOf = (doc: HalfCubeDocument, id: string) => doc.timeline.find((f) => f.id === id) as SketchFeature;

describe("sketch.create on a body face", () => {
  it("creates and opens the sketch on the face as one undo step; the open sketch has the projected edges", async () => {
    const { commands, store } = await setup(document(rectangle(3)));
    const depth = undoDepth(store);
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { face: { body: "b1", face: "f2:end" } }));
    expect(sketchOf(store.getSnapshot(), sketch).plane).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } });
    expect(commands.workspace.sketch?.getView().projected).toEqual(topFaceProjected);
    // A line from a projected corner: tied to it with a coincident constraint, the corner itself stays where it is.
    okResult(await commands.run("sketch.line.add", { start: { snap: "@vertex:f2:end:p1" }, end: { x: 10, y: 10 } }));
    const data = sketchOf(store.getSnapshot(), sketch).sketch;
    expect(data.constraints.some((c) => c.kind === "coincident" && c.refs.includes("@vertex:f2:end:p1"))).toBe(true);
    expect(data.points.some((p) => p.id.startsWith("@"))).toBe(false);
    okResult(await commands.run("sketch.finish"));
    expect(undoDepth(store)).toBe(depth + 2);
  });

  it("needs exactly one of plane and face", async () => {
    const { commands } = await setup(document(rectangle(3)));
    expect(await commands.run("sketch.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sketch.create", { plane: "xy", face: { body: "b1", face: "f2:end" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("refuses a face the shown model does not have and creates nothing", async () => {
    const { commands, store } = await setup(document(rectangle(3)));
    const answer = await commands.run("sketch.create", { face: { body: "b1", face: "f2:side:l9" } });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "face_not_found" } } });
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2"]);
  });
});

describe("sketch.setPlane", () => {
  it("puts a sketch on another face as one undo step, and is unavailable while a sketch is open", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const depth = undoDepth(store);
    okResult(await commands.run("sketch.setPlane", { sketch: "f5", face: { body: "b1", face: "f2:side:l1" } }));
    expect(sketchOf(store.getSnapshot(), "f5").plane).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l1" }, up: { x: 0, y: 0, z: 1 } });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("sketch.setPlane", { sketch: "f5", plane: "yz" }));
    expect(sketchOf(store.getSnapshot(), "f5").plane).toEqual({ kind: "originPlane", plane: "yz" });
    expect(await commands.run("sketch.setPlane", { sketch: "f9", plane: "xy" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    okResult(await commands.run("sketch.create", { plane: "xy" }));
    expect(await commands.run("sketch.setPlane", { sketch: "f5", plane: "xy" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("refuses the face of a body the sketch itself comes before", async () => {
    const { commands, store } = await setup(document(rectangle(3)));
    const answer = await commands.run("sketch.setPlane", { sketch: "f1", face: { body: "b1", face: "f2:end" } });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "face_not_usable", id: "f1" } } });
    expect(!answer.ok && refusalOfAnswer(answer.error)).toBe("notBefore");
    expect(sketchOf(store.getSnapshot(), "f1").plane).toEqual({ kind: "originPlane", plane: "xy" });
  });
});

describe("a sketch whose face is lost", () => {
  it("cannot be opened; the answer names the engine's problem, and choosing its plane again repairs it", async () => {
    const lost = faceSketchDocument(faceDisc(), { region: "c5", before: [faceJoinDocument().timeline[2]!] });
    const { commands, store } = await setup(lost);
    const answer = await commands.run("sketch.edit", { sketch: "f5" });
    // The engine says the stored face is lost (nothing of it is left); the window reads that as "choose another plane".
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "reference_lost", id: "f5", problem: { code: "reference_lost", refs: ["b1", "f2:end"] } } } });
    expect(!answer.ok && refusalOfAnswer(answer.error)).toBe("notFound");
    okResult(await commands.run("sketch.setPlane", { sketch: "f5", face: { body: "b1", face: "f3:end" } }));
    expect(sketchOf(store.getSnapshot(), "f5").plane).toMatchObject({ face: { body: "b1", face: "f3:end" } });
    okResult(await commands.run("sketch.edit", { sketch: "f5" }));
  });
});

describe("extrude.create of a region of a face sketch", () => {
  it("joins into the body of the face by default", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const r = okResult<{ feature: string; body: string }>(await commands.run("extrude.create", { sketch: "f5", region: "c5", distance: "5" }));
    expect(r.body).toBe("b1");
    expect(store.getSnapshot().timeline.at(-1)).toMatchObject({ id: r.feature, profile: { sketch: "f5", region: "c5" }, operation: "join", body: "b1" });
    expect(store.getSnapshot().components[0]!.bodies.map((b) => b.id)).toEqual(["b1"]);
  });
});

describe("sketch.setPlane on a face that cannot carry the sketch", () => {
  it("answers refused with the reason, so the choice stays open, and changes nothing", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const depth = undoDepth(store);
    const missing = await commands.run("sketch.setPlane", { sketch: "f5", face: { body: "b1", face: "f2:side:l9" } });
    expect(missing).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "face_not_found", id: "f5", problem: { code: "face_not_found" } } } });
    expect(!missing.ok && refusalOfAnswer(missing.error)).toBe("notFound");
    expect(undoDepth(store)).toBe(depth);
    expect(sketchOf(store.getSnapshot(), "f5").plane).toMatchObject({ face: { face: "f2:end" } });
  });
});

describe("finishing a face sketch and extruding it at once (the key E)", () => {
  it("sketch.finish followed by extrude.create joins the new region into the body of the face", async () => {
    const { commands, store } = await setup(document(rectangle(3)));
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { face: { body: "b1", face: "f2:end" } }));
    okResult(await commands.run("sketch.circle.add", { center: { x: 20, y: 20 }, diameter: "8" }));
    okResult(await commands.run("sketch.finish"));
    const circle = sketchOf(store.getSnapshot(), sketch).sketch.circles[0]!.id;
    const r = okResult<{ feature: string; body: string }>(await commands.run("extrude.create", { sketch, region: circle, distance: "3" }));
    expect(r.body).toBe("b1");
    expect(store.getSnapshot().timeline.at(-1)).toMatchObject({ profile: { sketch, region: circle }, operation: "join", body: "b1" });
  });
});

describe("a new extrusion of sketch areas hides its sketch", () => {
  const visible = (doc: HalfCubeDocument, id: string) => sketchOf(doc, id).visible;

  it("in the same undo step: undo shows the sketch again and takes the step away, redo hides it again", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("extrude.create", { sketch: "f5", region: "c5", distance: "5" }));
    expect(visible(store.getSnapshot(), "f5")).toBe(false);
    expect(undoDepth(store)).toBe(depth + 1);
    store.undo();
    expect(visible(store.getSnapshot(), "f5")).toBe(true);
    expect(store.getSnapshot().timeline.some((f) => f.id === r.feature)).toBe(false);
    store.redo();
    expect(visible(store.getSnapshot(), "f5")).toBe(false);
    expect(store.getSnapshot().timeline.at(-1)?.id).toBe(r.feature);
  });

  it("a sketch on an origin plane too; a sketch that was hidden before stays hidden", async () => {
    const doc = document(rectangle(3));
    const { commands, store } = await setup({ ...doc, timeline: [doc.timeline[0]!] });
    okResult(await commands.run("extrude.create", { sketch: "f1", region: "l1,l2,l3,l4", distance: "10" }));
    expect(visible(store.getSnapshot(), "f1")).toBe(false);
    const again = await setup({ ...doc, timeline: [{ ...doc.timeline[0]!, visible: false } as SketchFeature] });
    okResult(await again.commands.run("extrude.create", { sketch: "f1", region: "l1,l2,l3,l4", distance: "10" }));
    expect(visible(again.store.getSnapshot(), "f1")).toBe(false);
  });

  it("an extrusion of a body face hides nothing, and editing an existing extrusion leaves the eyes as they are", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc(), { region: "c5" }));
    expect(visible(store.getSnapshot(), "f5")).toBe(true);
    okResult(await commands.run("extrude.edit", { feature: "f6", distance: "7" }));
    expect(visible(store.getSnapshot(), "f5")).toBe(true);
    okResult(await commands.run("extrude.create", { face: { body: "b1", face: "f2:side:l1" }, distance: "2" }));
    expect(visible(store.getSnapshot(), "f5")).toBe(true);
    expect(visible(store.getSnapshot(), "f1")).toBe(true);
  });
});

describe("sketch.setVisible (the eye of a sketch row)", () => {
  it("hides and shows a sketch, one undo step each; a call that changes nothing makes none", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const depth = undoDepth(store);
    expect(okResult(await commands.run("sketch.setVisible", { sketch: "f5", visible: false }))).toEqual({ sketch: "f5", visible: false, changed: true });
    expect(sketchOf(store.getSnapshot(), "f5").visible).toBe(false);
    expect(okResult(await commands.run("sketch.setVisible", { sketch: "f5", visible: false }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("sketch.setVisible", { sketch: "f5", visible: true }));
    expect(sketchOf(store.getSnapshot(), "f5").visible).toBe(true);
    expect(undoDepth(store)).toBe(depth + 2);
    // The sketch data keeps its identity: the areas cached for it stay valid.
    const data = sketchOf(store.getSnapshot(), "f5").sketch;
    okResult(await commands.run("sketch.setVisible", { sketch: "f5", visible: false }));
    expect(sketchOf(store.getSnapshot(), "f5").sketch).toBe(data);
  });

  it("names an unknown sketch and a step that is no sketch", async () => {
    const { commands } = await setup(faceSketchDocument(faceDisc()));
    expect(await commands.run("sketch.setVisible", { sketch: "f9", visible: false })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("sketch.setVisible", { sketch: "f2", visible: false })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("sketch.setVisible", { sketch: "f5" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("sketch.create on the plane of another sketch (sketchPlane)", () => {
  it("copies a body face plane (the same face, the same up direction), as one undo step", async () => {
    const { commands, store } = await setup(faceSketchDocument(faceDisc()));
    const depth = undoDepth(store);
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { sketchPlane: "f5" }));
    expect(sketchOf(store.getSnapshot(), sketch).plane).toEqual(sketchOf(store.getSnapshot(), "f5").plane);
    expect(sketchOf(store.getSnapshot(), sketch).plane).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } });
    expect(sketchOf(store.getSnapshot(), sketch).visible).toBe(true);
    okResult(await commands.run("sketch.finish"));
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("copies an origin plane", async () => {
    const { commands, store } = await setup(document(rectangle(3)));
    const { sketch } = okResult<{ sketch: string }>(await commands.run("sketch.create", { sketchPlane: "f1" }));
    expect(sketchOf(store.getSnapshot(), sketch).plane).toEqual({ kind: "originPlane", plane: "xy" });
  });

  it("needs exactly one plane, names an unknown sketch, and refuses a face the shown model no longer has (nothing is created)", async () => {
    const { commands } = await setup(document(rectangle(3)));
    expect(await commands.run("sketch.create", { sketchPlane: "f1", plane: "xy" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sketch.create", { sketchPlane: "f9" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "f9" } } });
    expect(await commands.run("sketch.create", { sketchPlane: "f2" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    // The face of f5 was extruded away by a later step (f3 joins the whole top face): the plane of f5 cannot carry a new sketch at the end.
    const lost = faceSketchDocument(faceDisc());
    const gone = await setup({ ...lost, timeline: [...lost.timeline, faceJoinDocument().timeline[2]!] });
    const answer = await gone.commands.run("sketch.create", { sketchPlane: "f5" });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "face_not_found" } } });
    expect(!answer.ok && refusalOfAnswer(answer.error)).toBe("notFound");
    expect(gone.store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2", "f5", "f3"]);
  });
});
