// The meshes the window holds (app/src/model/held-meshes.ts): they are named with every model.sync, a body that comes without its buffers gets the very same mesh,
// a mesh the engine left out although it is not here is asked for in full, and what is kept is bounded. A scripted link plays the engine.
import { describe, expect, it } from "vitest";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { fingerprint } from "../../../app/src/engine/hang-guard.ts";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import type { HeldMesh, ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HeldMeshes, MAX_WASTE_BYTES, MeshNotHeldError } from "../../../app/src/model/held-meshes.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { meshDocument } from "./mesh-fixture.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const NONE = { offset: 0, byteLength: 0 };

interface Given {
  id: string;
  key: string;
  /** Triangles of the mesh, three corners each. */
  triangles?: number;
  held?: boolean;
}

/** An answer with these bodies as the engine sends it: one payload for all of them. */
function answer(revision: number, purpose: "commit" | "preview", given: readonly Given[]): { message: ModelResult; payload: ArrayBuffer } {
  let at = 0;
  const part = (bytes: number) => {
    const ref = { offset: at, byteLength: bytes };
    at += bytes;
    return ref;
  };
  const bodies = given.map(({ id, key, triangles = 1, held }) => {
    const n = triangles * 3;
    const counts = { vertexCount: n, triangleCount: triangles, edgePointCount: 0, origin: { x: 0, y: 0, z: 0 } };
    const mesh = held ? { ...counts, positions: NONE, normals: NONE, indices: NONE, triangleFace: NONE, edgePoints: NONE, held: true } : { ...counts, positions: part(n * 12), normals: part(n * 12), indices: part(n * 4), triangleFace: part(triangles * 4), edgePoints: NONE };
    return { bodyId: id, featureId: "f1", meshKey: key, preview: false, volume: 1, area: 1, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } }, faces: [], edges: [], mesh };
  });
  const message = { type: "modelResult", replyTo: 1, revision, purpose, outcome: "ok", steps: [], bodies, timings: { rebuildMs: 0, meshMs: 0, encodeMs: 0, totalMs: 0 } } as ModelResult;
  return { message, payload: new ArrayBuffer(at) };
}

const take = (h: HeldMeshes, revision: number, purpose: "commit" | "preview", given: readonly Given[]) => {
  const a = answer(revision, purpose, given);
  return h.take(a.message, a.payload);
};

describe("the meshes that are held", () => {
  it("are named by key and answer, and a body without its buffers has the very same mesh", () => {
    const h = new HeldMeshes();
    expect(h.list()).toEqual([]);
    const [a] = take(h, 1, "commit", [{ id: "b1", key: "A" }, { id: "b2", key: "B" }]);
    expect(h.list()).toEqual([{ meshKey: "A", revision: 1 }, { meshKey: "B", revision: 1 }]);
    const [again, changed] = take(h, 2, "commit", [{ id: "b1", key: "A", held: true }, { id: "b2", key: "C" }]);
    expect(again!.mesh).toBe(a!.mesh);
    expect(changed!.mesh.positions).toHaveLength(9);
    // B is not shown any more and not kept.
    expect(h.list()).toEqual([{ meshKey: "A", revision: 2 }, { meshKey: "C", revision: 2 }]);
  });

  it("are those of the document too while a dialog previews, so a cancelled dialog needs nothing again", () => {
    const h = new HeldMeshes();
    const [a] = take(h, 1, "commit", [{ id: "b1", key: "A" }]);
    take(h, 2, "preview", [{ id: "b1", key: "P" }]);
    take(h, 3, "preview", [{ id: "b1", key: "Q" }]);
    expect(h.list().map((m) => m.meshKey).sort()).toEqual(["A", "Q"]);
    expect(take(h, 4, "commit", [{ id: "b1", key: "A", held: true }])[0]!.mesh).toBe(a!.mesh);
    expect(h.list()).toEqual([{ meshKey: "A", revision: 4 }]);
  });

  it("never take another mesh for one that is missing or has another size, and stay as they were", () => {
    const h = new HeldMeshes();
    take(h, 1, "commit", [{ id: "b1", key: "A" }]);
    expect(() => take(h, 2, "commit", [{ id: "b1", key: "X", held: true }])).toThrow(MeshNotHeldError);
    expect(() => take(h, 2, "commit", [{ id: "b1", key: "A", triangles: 2, held: true }])).toThrow(MeshNotHeldError);
    expect(h.list()).toEqual([{ meshKey: "A", revision: 1 }]);
  });

  it("do not keep a large answer alive for one small mesh of it", () => {
    const h = new HeldMeshes();
    const large = Math.ceil((MAX_WASTE_BYTES * 2) / 100);
    const [small] = take(h, 1, "commit", [{ id: "b1", key: "small" }, { id: "b2", key: "large", triangles: large }]);
    expect(small!.mesh.positions.buffer.byteLength).toBeGreaterThan(MAX_WASTE_BYTES);
    const [kept] = take(h, 2, "commit", [{ id: "b1", key: "small", held: true }]);
    expect(kept!.mesh.positions).toEqual(small!.mesh.positions);
    expect(kept!.mesh.positions.buffer.byteLength).toBe(36);
  });
});

describe("what the engine is sent", () => {
  /** Answers every model.sync with one body; `leaveOut` decides whether its mesh comes along. */
  function rig(leaveOut = (held: HeldMesh[] | undefined, _count: number): boolean => Boolean(held?.length), older = false) {
    const sent: (HeldMesh[] | undefined)[] = [];
    const commands: object[] = [];
    const link: EngineLink = {
      isReady: () => true,
      onReady: () => () => undefined,
      request: ((command: { revision: number; purpose: "commit"; heldMeshes?: HeldMesh[] }) => {
        sent.push(command.heldMeshes);
        commands.push(command);
        if (older && command.heldMeshes) return { id: 1, reply: Promise.reject(new EngineCommandError({ type: "error", replyTo: 1, code: "bad_message", message: 'Command "model.sync" has no field "heldMeshes".' }, 1)) };
        return { id: 1, reply: Promise.resolve(answer(command.revision, command.purpose, [{ id: "b1", key: "A", held: leaveOut(command.heldMeshes, sent.length) }])) };
      }) as unknown as EngineLink["request"],
      cancel: () => undefined,
    };
    const store = new DocumentStore(meshDocument([]));
    return { sent, commands, store, sync: new ModelSync(link, store) };
  }

  it("names nothing the first time, then what is shown; the mesh stays the same object", async () => {
    const r = rig();
    await flush();
    const first = r.sync.getView().bodies[0]!.mesh;
    void r.sync.refresh();
    await flush();
    expect(r.sent).toEqual([undefined, [{ meshKey: "A", revision: 1 }]]);
    expect(r.sync.getView().bodies[0]!.mesh).toBe(first);
  });

  it("asks once more in full when a mesh is left out that is not here", async () => {
    const r = rig((_held, count) => count === 1);
    await flush();
    await flush();
    expect(r.sent).toEqual([undefined, undefined]);
    expect(r.sync.getView()).toMatchObject({ revision: 2, pending: false });
    expect(r.sync.getView().error).toBeUndefined();
    expect(r.sync.getView().bodies[0]!.mesh.positions).toHaveLength(9);
  });

  it("an engine that does not know the list is asked again without it, the answer arrives all the same, and it is not given one any more", async () => {
    const r = rig(undefined, true);
    await flush();
    const answers = [await r.sync.refresh(), await r.sync.refresh()];
    expect(answers.map((a) => a.kind)).toEqual(["done", "done"]);
    expect(r.sent).toEqual([undefined, [{ meshKey: "A", revision: 1 }], undefined, undefined]);
    expect(r.sync.getView()).toMatchObject({ revision: 4, pending: false });
    expect(r.sync.getView().error).toBeUndefined();
  });

  it("is the same work for the guard against hanging documents, whatever is held", async () => {
    const r = rig();
    await flush();
    void r.sync.refresh();
    await flush();
    expect(fingerprint(r.commands[1]!)).toBe(fingerprint(r.commands[0]!));
  });
});
