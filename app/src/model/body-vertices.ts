// The corners of a body between the engine and the 3D view. The engine lists them with persistent names (BodyResult.vertices); the view
// picks them by their index in that list (EntityRef { kind: "vertex", bodyId, vertexId }). This file turns the list into the view's buffer
// and a pick of the view back into the reference a step stores. Pure functions, tested in Node.
import type { BodyVertex, BodyVertexGeomRef, ConstructionGeomRef, CoordinateSystemGeomRef, OriginAxisRef, OriginPointRef } from "../engine/generated/protocol.ts";
import { coordinateSystemPartOfRef } from "../viewport/construction-pick.ts";
import { originAxisOfRef, originPointOfRef } from "../viewport/construction.ts";
import type { EntityRef } from "../viewport/types.ts";
import { xyzFrom, type XyzArray } from "../viewport/render-origin.ts";

/** The places of the corners as the view's xyz buffer (mm); its index is the vertex id of the view. Null for a body without corners. */
export function vertexPositions(vertices: readonly BodyVertex[] | undefined): XyzArray | null {
  if (!vertices || vertices.length === 0) return null;
  // The engine sends the corners as 64-bit numbers; far from the origin they stay 64-bit (render-origin.ts XyzArray).
  return xyzFrom(vertices.flatMap((v) => [v.point.x, v.point.y, v.point.z]));
}

/** The corner a view pick names: its name as a new reference stores it (BodyVertex.refName where the engine gives a shorter one, else its persistent name). */
export function vertexRefName(vertices: readonly BodyVertex[] | undefined, vertexId: number): string | null {
  const v = vertices?.[vertexId];
  return v ? (v.refName ?? v.name) : null;
}

/** What a body of the shown model offers for the lookup: its id and its corners. */
export interface VertexBody {
  id: string;
  vertices?: readonly BodyVertex[];
}

/**
 * The reference a pick stands for, as a step stores it: a corner of a body is `{ kind: "bodyVertex", vertex: { body, vertex } }` (a point),
 * a construction plane, axis or point is `{ kind: "construction", step }`, an origin axis or the origin point of the view (the reserved ids
 * "origin:x|y|z" and "origin:point", which name no step) is `{ kind: "originAxis", axis }` or `{ kind: "originPoint" }`. Null for every other pick (faces, edges and the rest have their own
 * lookups) and for a corner that is not in the shown model any more.
 */
export function entityGeomRef(ref: EntityRef, bodies: readonly VertexBody[]): BodyVertexGeomRef | ConstructionGeomRef | CoordinateSystemGeomRef | OriginAxisRef | OriginPointRef | null {
  // The origin axes, the origin point and the parts of a coordinate system ("f3:xy") are no steps: they are told apart by their ids before any step is looked up.
  if (ref.kind === "construction") return originAxisOfRef(ref) ?? originPointOfRef(ref) ?? coordinateSystemPartOfRef(ref) ?? { kind: "construction", step: ref.stepId };
  if (ref.kind !== "vertex") return null;
  const name = vertexRefName(bodies.find((b) => b.id === ref.bodyId)?.vertices, ref.vertexId);
  return name === null ? null : { kind: "bodyVertex", vertex: { body: ref.bodyId, vertex: name } };
}
