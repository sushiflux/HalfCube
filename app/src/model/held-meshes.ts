// The bodies the window has already, so the engine need not send them again: a change of one body beside a mesh of a million triangles, or beside
// four hundred bodies with all the names of their faces, edges and corners, would otherwise bring all of it over again each time. Every
// model.sync names the meshes by their key and the answer they came with (model.sync.heldMeshes, omitHeldBodies); a body the engine recognises
// comes without its buffers and its description, and both are the very same objects as before.
//
// Mesh and description are kept as one: they came in the same answer (or the engine confirmed them together), and an answer is completed from
// what its own request named (HeldMeshes.name), never from what arrived in between. So every reader of an answer sees whole bodies.
//
// Kept are the meshes of the last answer and those of the last answer for the document itself: the second ones are what is shown again when a dialog is
// cancelled. Nothing older is kept, so the memory stays that of what is or was just shown.
import type { BodyResult, HeldMesh, ModelResult } from "../engine/generated/protocol.ts";
import type { BodyView } from "./editors.ts";
import { bodyView, meshView } from "./payload.ts";

type Mesh = BodyView["mesh"];

interface Kept {
  mesh: Mesh;
  /** What the engine said about the body, complete. */
  body: BodyResult;
  /** The newest answer that sent the mesh or said that it is still this one. */
  revision: number;
}

/** What one model.sync names, and how its answer becomes whole. */
export interface NamedMeshes {
  list: HeldMesh[];
  /** The answer with the bodies the engine left out filled in. Throws MeshNotHeldError when it left out one that was not named or is another one. */
  complete(m: ModelResult): ModelResult;
}

/** The engine left out a body or its mesh that is not here (or not the one it means): everything has to be asked for in full. */
export class MeshNotHeldError extends Error {
  constructor(body: string) {
    super(`The engine left out body ${body} or its mesh, but the window does not hold it.`);
    this.name = "MeshNotHeldError";
  }
}

/** Whether these are the buffers the engine means: the counts it sends are those of the buffers it left out. */
const fits = (mesh: Mesh, b: BodyResult): boolean =>
  mesh.positions.length === b.mesh.vertexCount * 3 && mesh.triangleFace.length === b.mesh.triangleCount && mesh.edgePoints.length === b.mesh.edgePointCount * 3;

const arraysOf = (m: Mesh) => [m.positions, m.normals, m.indices, m.triangleFace, m.edgePoints];
/** The bytes of a mesh that lie in this payload (a far body's positions have their own memory, see releaseWaste). */
const bytesIn = (m: Mesh, buffer: ArrayBufferLike): number => arraysOf(m).reduce((sum, a) => sum + (a.buffer === buffer ? a.byteLength : 0), 0);

/** The arrays of an answer are views on its one payload, so one small mesh keeps all of it alive. Above this much waste the mesh gets its own memory. */
export const MAX_WASTE_BYTES = 8 * 1024 * 1024;

export class HeldMeshes {
  private shown = new Map<string, Kept>();
  private committed = new Map<string, Kept>();
  /** The mesh that belongs to a body filled in by complete(), until take() has it: kept longer it would keep a whole payload alive (releaseWaste). */
  private readonly meshes = new WeakMap<BodyResult, Mesh>();

  /** What a model.sync names. Every key once: the engine does not trust one that comes twice. */
  name(): NamedMeshes {
    const kept = new Map([...this.committed, ...this.shown]);
    return {
      list: [...kept].map(([meshKey, { revision }]) => ({ meshKey, revision })),
      complete: (m) => (m.bodies.some((b) => b.held === true) ? { ...m, bodies: m.bodies.map((b) => (b.held === true ? this.whole(b, kept.get(b.meshKey)) : b)) } : m),
    };
  }

  private whole(b: BodyResult, kept: Kept | undefined): BodyResult {
    if (!kept || kept.body.bodyId !== b.bodyId || kept.body.featureId !== b.featureId || !fits(kept.mesh, b)) throw new MeshNotHeldError(b.bodyId);
    const body: BodyResult = { ...kept.body, preview: b.preview, mesh: b.mesh };
    this.meshes.set(body, kept.mesh);
    return body;
  }

  /** Forgets everything: the next answer brings every mesh in full. */
  clear(): void {
    this.shown = new Map();
    this.committed = new Map();
  }

  /** The bodies of an answer that is going to be shown, with the meshes it brings and the ones that are here. Throws MeshNotHeldError and changes nothing when one is not. */
  take(m: Pick<ModelResult, "bodies" | "revision" | "purpose">, payload: ArrayBuffer | null): BodyView[] {
    const next = new Map<string, Kept>();
    for (const b of m.bodies) next.set(b.meshKey, { mesh: b.mesh.held === true ? this.heldMesh(b) : meshView(b, payload), body: b, revision: m.revision });
    for (const b of m.bodies) this.meshes.delete(b);
    const committed = m.purpose === "commit" ? next : this.committed;
    releaseWaste([...next.values(), ...committed.values()]);
    this.shown = next;
    this.committed = committed;
    return m.bodies.map((b) => bodyView(b, payload, next.get(b.meshKey)!.mesh));
  }

  private heldMesh(b: BodyResult): Mesh {
    const mesh = this.meshes.get(b) ?? (this.shown.get(b.meshKey) ?? this.committed.get(b.meshKey))?.mesh;
    // A body that is still not whole was never completed: its names are missing, so it must not be shown.
    if (!mesh || b.held === true || !fits(mesh, b)) throw new MeshNotHeldError(b.bodyId);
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
