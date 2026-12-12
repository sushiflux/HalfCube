// A face that is the only piece left of a bigger one is named twice by the engine: its persistent name (f2:end#1) and the shorter name a new
// reference stores (BodyFace.refName, f2:end). A step that stored the short name must find the face in the shown model, or the
// application would answer face_not_found for a face the engine resolves. The answers of the engine here are made by hand, because the
// recordings have no face that was cut; the engine's own side is tested in the engine's naming regression tests.
import { describe, expect, it } from "vitest";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { BodyFace, BodyResult } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { SketchPlaneError } from "../../../app/src/model/sketch-frames.ts";
import { document, faceDisc, faceSketchDocument, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { fakeEngine } from "../commands/helpers.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const EMPTY = { offset: 0, byteLength: 0 };
const plane = { point: { x: 30, y: 20, z: 3 }, normal: { x: 0, y: 0, z: 1 } };

/** A body b1 whose faces are the given ones (no geometry: the model layer only reads the names and planes). */
function bodyWith(faces: BodyFace[]): BodyResult {
  return {
    bodyId: "b1",
    featureId: "f2",
    meshKey: "k1",
    preview: false,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces,
    edges: [],
    mesh: { vertexCount: 0, triangleCount: 0, edgePointCount: 0, origin: { x: 0, y: 0, z: 0 }, positions: EMPTY, normals: EMPTY, indices: EMPTY, triangleFace: EMPTY, edgePoints: EMPTY },
  };
}

const face = (name: string, refName?: string): BodyFace => ({
  name,
  ...(refName ? { refName } : {}),
  surface: "plane",
  triangleStart: 0,
  triangleCount: 0,
  plane,
});

/** A model whose every model.sync answers the stand-in's steps with the given body. */
async function modelShowing(doc: HalfCubeDocument, faces: BodyFace[]) {
  const base = fakeEngine();
  const link: EngineLink = {
    ...base.link,
    request: (command) => {
      const handle = base.link.request(command);
      if (command.type !== "model.sync") return handle;
      return {
        id: handle.id,
        reply: handle.reply.then((r) => ({ ...r, message: { ...(r.message as object), bodies: [bodyWith(faces)] } })),
      } as ReturnType<EngineLink["request"]>;
    },
  };
  const model = new HalfCubeModelImpl(link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  for (let i = 0; i < 50 && model.getModelView().bodies.length === 0; i++) await flush();
  expect(model.getModelView().bodies[0]?.faces.map((f) => f.refName)).toEqual(faces.map((f) => f.refName));
  return model;
}

const sketchPlaneOf = (m: HalfCubeModelImpl, id: string) => {
  const f = m.document.getSnapshot().timeline.find((x) => x.id === id);
  return f?.type === "sketch" ? f.plane : null;
};

describe("a sketch plane named by a reference name", () => {
  const doc = faceSketchDocument(faceDisc());

  it("is found in the shown model and stored as it was given, by the persistent or by the reference name", async () => {
    const m = await modelShowing(doc, [face("f2:end#1", "f2:end"), face("f2:start")]);
    expect(m.setSketchPlane("f5", { kind: "bodyFace", face: { body: "b1", face: "f2:end" } })).toEqual({ ok: true });
    expect(sketchPlaneOf(m, "f5")).toMatchObject({ kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
    expect(m.setSketchPlane("f5", { kind: "bodyFace", face: { body: "b1", face: "f2:end#1" } })).toEqual({ ok: true });
    expect(sketchPlaneOf(m, "f5")).toMatchObject({ face: { body: "b1", face: "f2:end#1" } });
  });

  it("a name that is no face's own or reference name stays face_not_found, also when pieces of it exist", async () => {
    // Two pieces: neither one carries the short name, which would be ambiguous; the application's own check refuses it.
    const m = await modelShowing(doc, [face("f2:end#1"), face("f2:end#2"), face("f2:start")]);
    let error: unknown;
    try {
      m.setSketchPlane("f5", { kind: "bodyFace", face: { body: "b1", face: "f2:end" } });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(SketchPlaneError);
    expect((error as SketchPlaneError).problem).toMatchObject({ code: "face_not_found", refs: ["b1", "f2:end"] });
    expect(sketchPlaneOf(m, "f5")).toMatchObject({ face: { body: "b1", face: "f2:end" } });
  });
});

describe("an extrusion of a face named by a reference name", () => {
  it("knows the plane of that face for its arrow", async () => {
    const m = await modelShowing(document(rectangle(3)), [face("f2:end#1", "f2:end"), face("f2:start")]);
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f2:end" }, distance: mmQ(5) });
    expect(editor.getView().facePlane).toEqual(plane);
    editor.cancel();
  });

  it("a model without pieces: the name is its persistent name, and the plane is found as before", async () => {
    const m = await modelShowing(document(rectangle(3)), [face("f2:end"), face("f2:start")]);
    const editor = m.startFaceExtrude({ face: { body: "b1", face: "f2:end" }, distance: mmQ(5) });
    expect(editor.getView().facePlane).toEqual(plane);
    editor.cancel();
  });
});
