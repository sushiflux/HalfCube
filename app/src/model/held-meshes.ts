// The body meshes the window has already, so the engine need not send them again: a change of one body beside a mesh of a million triangles would
// otherwise bring those triangles over again each time. Every model.sync names the meshes by their key and the answer they came with
// (model.sync.heldMeshes); a body the engine recognises comes without its buffers, and its mesh is the very same object as before.
//
// Kept are the meshes of the last answer and those of the last answer for the document itself: the second ones are what is shown again when a dialog is
// cancelled. Nothing older is kept, so the memory stays that of what is or was just shown.
import type { BodyResult, HeldMesh, ModelResult } from "../engine/generated/protocol.ts";
import type { BodyView } from "./editors.ts";
import { bodyView, meshView } from "./payload.ts";

type Mesh = BodyView["mesh"];

interface Kept {
  mesh: Mesh;
  /** The newest answer that sent the mesh or said that it is still this one. */
  revision: number;
}

/** The engine left out a mesh that is not here (or not the one it means): everything has to be asked for in full. */
export class MeshNotHeldError extends Error {
  constructor(body: string) {
    super(`The engine left out the mesh of body ${body}, but the window does not hold it.`);
    this.name = "MeshNotHeldError";
  }
}

const arraysOf = (m: Mesh) => [m.positions, m.normals, m.indices, m.triangleFace, m.edgePoints];
/** The bytes of a mesh that lie in this payload (a far body's positions have their own memory, see releaseWaste). */
const bytesIn = (m: Mesh, buffer: ArrayBufferLike): number => arraysOf(m).reduce((sum, a) => sum + (a.buffer === buffer ? a.byteLength : 0), 0);

/** The arrays of an answer are views on its one payload, so one small mesh keeps all of it alive. Above this much waste the mesh gets its own memory. */
export const MAX_WASTE_BYTES = 8 * 1024 * 1024;

export class HeldMeshes {
  private shown = new Map<string, Kept>();
  private committed = new Map<string, Kept>();

  /** What a model.sync names. Every key once: the engine does not trust one that comes twice. */
  list(): HeldMesh[] {
    return [...new Map([...this.committed, ...this.shown])].map(([meshKey, { revision }]) => ({ meshKey, revision }));
  }

  /** Forgets everything: the next answer brings every mesh in full. */
  clear(): void {
    this.shown = new Map();
    this.committed = new Map();
  }

  /** The bodies of an answer that is going to be shown, with the meshes it brings and the ones that are here. Throws MeshNotHeldError and changes nothing when one is not. */
  take(m: Pick<ModelResult, "bodies" | "revision" | "purpose">, payload: ArrayBuffer | null): BodyView[] {
    const next = new Map<string, Kept>();
    for (const b of m.bodies) next.set(b.meshKey, { mesh: b.mesh.held === true ? this.heldMesh(b) : meshView(b, payload), revision: m.revision });
    const committed = m.purpose === "commit" ? next : this.committed;
    releaseWaste([...next.values(), ...committed.values()]);
    this.shown = next;
    this.committed = committed;
    return m.bodies.map((b) => bodyView(b, payload, next.get(b.meshKey)!.mesh));
  }

  private heldMesh(b: BodyResult): Mesh {
    const mesh = (this.shown.get(b.meshKey) ?? this.committed.get(b.meshKey))?.mesh;
    const fits = mesh && mesh.positions.length === b.mesh.vertexCount * 3 && mesh.triangleFace.length === b.mesh.triangleCount && mesh.edgePoints.length === b.mesh.edgePointCount * 3;
    if (!fits) throw new MeshNotHeldError(b.bodyId);
    return mesh;
  }
}

/**
 * Gives the meshes of a payload their own memory when most of that payload is no longer used. The normals are always a view on the payload;
 * the positions and edge points of a body far from the origin are not (they are model coordinates of their own, payload.ts xyzWithOrigin).
 */
function releaseWaste(kept: readonly Kept[]): void {
  const byPayload = new Map<ArrayBufferLike, Set<Mesh>>();
  for (const { mesh } of kept) {
    const buffer = mesh.normals.buffer;
    byPayload.set(buffer, (byPayload.get(buffer) ?? new Set()).add(mesh));
  }
  const own = new Map<Mesh, Mesh>();
  for (const [buffer, meshes] of byPayload) {
    const used = [...meshes].reduce((sum, m) => sum + bytesIn(m, buffer), 0);
    if (buffer.byteLength - used <= Math.max(MAX_WASTE_BYTES, used)) continue;
    for (const m of meshes) own.set(m, { positions: m.positions.slice(), normals: m.normals.slice(), indices: m.indices.slice(), triangleFace: m.triangleFace.slice(), edgePoints: m.edgePoints.slice() });
  }
  if (own.size > 0) for (const k of kept) k.mesh = own.get(k.mesh) ?? k.mesh;
}
