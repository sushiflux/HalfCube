// What the thread dialog can tell about a cylindrical face from the mesh the engine sent, before the step is built: its diameter, whether it
// is the wall of a hole (an inner thread) and how long it is along its axis. The engine decides all of this again from the exact surface at
// every rebuild (engine/src/features/thread_ops.cpp) and refuses a thread whose stored side no longer fits (thread_not_cylinder); the
// estimate here only fills in the dialog (the side to store, the size to suggest). Pure functions, run in Node.
//
// The mesh carries the exact surface normal at every vertex (pointing out of the material), and every vertex lies on the surface. On a
// cylinder every normal is perpendicular to the axis, so two normals at an angle give the axis direction; the axis then lies at the same
// signed distance s along every normal from its point (s > 0: the normal points away from the axis, the outside of a shaft; s < 0: towards
// it, the wall of a hole), and |s| is the radius.
import type { BodyMeshView, BodyView } from "../../model/editors.ts";

export interface CylinderEstimate {
  /** mm. */
  diameter: number;
  /** The face's normal points to its axis: the wall of a hole. */
  internal: boolean;
  /** The extent of the face along its axis, mm. */
  length: number;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3): number => Math.hypot(a[0], a[1], a[2]);

/** The vertices of the face's triangles, each once. */
function faceVertices(mesh: BodyMeshView, triangleStart: number, triangleCount: number): number[] {
  const seen = new Set<number>();
  for (let t = triangleStart; t < triangleStart + triangleCount; t += 1) for (let k = 0; k < 3; k += 1) seen.add(mesh.indices[t * 3 + k]!);
  return [...seen];
}

/**
 * The cylinder of a face of a body as the view shows it, or null when the face is no cylinder (BodyFace.surface) or its mesh is too small to
 * tell (a sliver whose normals hardly turn).
 */
export function cylinderOfFace(body: Pick<BodyView, "faces" | "mesh">, faceIndex: number): CylinderEstimate | null {
  const face = body.faces[faceIndex];
  if (!face || face.surface !== "cylinder") return null;
  const mesh = body.mesh;
  const ids = faceVertices(mesh, face.triangleStart, face.triangleCount);
  if (ids.length < 3) return null;
  const p = (i: number): V3 => [mesh.positions[i * 3]!, mesh.positions[i * 3 + 1]!, mesh.positions[i * 3 + 2]!];
  const n = (i: number): V3 => [mesh.normals[i * 3]!, mesh.normals[i * 3 + 1]!, mesh.normals[i * 3 + 2]!];

  // The axis: the cross product of the first normal and the one most at an angle to it.
  const first = ids[0]!;
  let other = first;
  let widest = 0;
  for (const i of ids) {
    const c = norm(cross(n(first), n(i)));
    if (c > widest) {
      widest = c;
      other = i;
    }
  }
  if (widest < 1e-3) return null;
  const axisRaw = cross(n(first), n(other));
  const axis = scale(axisRaw, 1 / norm(axisRaw));
  const flat = (v: V3): V3 => sub(v, scale(axis, dot(v, axis)));

  // s from the pair: q_a - s m_a = q_b - s m_b (in the plane across the axis), solved in the least-squares sense.
  const dq = sub(flat(p(other)), flat(p(first)));
  const dm = sub(flat(n(other)), flat(n(first)));
  const s = dot(dq, dm) / dot(dm, dm);
  if (!Number.isFinite(s) || s === 0) return null;
  // The radius as the mean distance of all vertices from the axis point the pair gives (smooths the float rounding of the mesh).
  const centre = sub(flat(p(first)), scale(flat(n(first)), s));
  let radius = 0;
  let low = Infinity;
  let high = -Infinity;
  for (const i of ids) {
    radius += norm(sub(flat(p(i)), centre));
    const h = dot(p(i), axis);
    low = Math.min(low, h);
    high = Math.max(high, h);
  }
  radius /= ids.length;
  return { diameter: 2 * radius, internal: s < 0, length: high - low };
}

/** What a pick needs to turn a face of the view into the stored reference (steps/ui-types.ts FaceLookup). */
export type FaceNameLookup = (bodyId: string, faceId: number) => { name: string } | undefined;

/** A pick of the view as a face the step stores, with what the view tells about its cylinder; null for anything that is no measurable cylinder. */
export function cylinderPick(
  ref: { kind: string; bodyId?: string; faceId?: number },
  bodies: readonly Pick<BodyView, "id" | "preview" | "faces" | "mesh">[],
  lookup: FaceNameLookup,
): { face: { body: string; face: string }; cylinder: CylinderEstimate } | null {
  if (ref.kind !== "face" || ref.bodyId === undefined || ref.faceId === undefined) return null;
  const body = bodies.find((b) => b.id === ref.bodyId && !b.preview);
  const named = lookup(ref.bodyId, ref.faceId);
  if (!body || !named) return null;
  const cylinder = cylinderOfFace(body, ref.faceId);
  return cylinder ? { face: { body: ref.bodyId, face: named.name }, cylinder } : null;
}

/** What the view tells about a stored face (found by its reference or persistent name, like the selection marks it), or null when the shown model does not have it. */
export function cylinderOfStored(face: { body: string; face: string }, bodies: readonly Pick<BodyView, "id" | "preview" | "faces" | "mesh">[]): CylinderEstimate | null {
  const body = bodies.find((b) => b.id === face.body && !b.preview);
  if (!body) return null;
  const index = body.faces.findIndex((f) => (f.refName ?? f.name) === face.face || f.name === face.face);
  return index >= 0 ? cylinderOfFace(body, index) : null;
}
