// Turns what the model layer knows about the closed areas of a sketch (ProfileView, in the engine's plane frame) into what the 3D
// view draws and picks (ProfileData), and places the drag arrow of the extrude command. Pure functions, no React, no DOM.
import { stepsInHiddenComponents } from "../../document/components.ts";
import type { HalfCubeDocument } from "../../document/types.ts";
import type { PlaneFrame } from "../../engine/generated/protocol.ts";
import { isNamedBy, referenceName, type ProfileView } from "../../model/index.ts";
import type { EntityRef, ExtrudeHandle, ProfileData, Vec2 } from "../../viewport/index.ts";
import type { CatalogueEntry, ProfileRef } from "./profile-catalogue.ts";

/** The engine's frame (origin, u, v, normal) as the view's frame (origin, xAxis, yAxis; the normal is their cross product). */
export function viewFrame(frame: PlaneFrame): ProfileData["plane"] {
  const { origin, u, v } = frame;
  return { origin: [origin.x, origin.y, origin.z], xAxis: [u.x, u.y, u.z], yAxis: [v.x, v.y, v.z] };
}

/** Fill triangles without an index buffer: u v for each of the three vertices of every triangle, as the view takes them. */
export function expandTriangles(fill: ProfileView["fill"]): Float32Array {
  const { positions, indices } = fill;
  const out = new Float32Array(indices.length * 2);
  for (let i = 0; i < indices.length; i++) {
    const index = indices[i] ?? 0;
    out[i * 2] = positions[index * 2] ?? 0;
    out[i * 2 + 1] = positions[index * 2 + 1] ?? 0;
  }
  return out;
}

/** One outline per loop (outer first, then the holes), as (u, v) points. */
export function outlineOf(loops: readonly Float32Array[]): Vec2[][] {
  return loops.map((loop) => {
    const points: Vec2[] = [];
    for (let i = 0; i + 1 < loop.length; i += 2) points.push([loop[i] ?? 0, loop[i + 1] ?? 0]);
    return points;
  });
}

export function profileData(entry: CatalogueEntry, profile: ProfileView): ProfileData {
  return {
    sketchId: entry.sketchId,
    regionId: profile.key,
    plane: viewFrame(entry.frame),
    triangles: expandTriangles(profile.fill),
    outline: outlineOf(profile.loops),
  };
}

/** The areas the view offers: all of them, or (editing an existing extrusion) only those of its own sketch. */
export function offeredProfiles(entries: readonly CatalogueEntry[], onlySketch: string | null): ProfileData[] {
  return entries.filter((e) => onlySketch === null || e.sketchId === onlySketch).flatMap((e) => e.profiles.map((p) => profileData(e, p)));
}

/**
 * The areas the view offers while selecting (nothing else uses the mouse): those of the sketches that are shown (their eye is on, and no component
 * around them is hidden). The open sketch is not in the catalogue. A hidden sketch offers nothing, so the face under one of its areas is what a click takes.
 */
export function restingProfiles(entries: readonly CatalogueEntry[], doc: Pick<HalfCubeDocument, "components" | "timeline">): ProfileData[] {
  const covered = stepsInHiddenComponents(doc);
  const shown = new Set(doc.timeline.filter((f) => f.type === "sketch" && f.visible === true && !covered.has(f.id)).map((f) => f.id));
  return offeredProfiles(entries.filter((e) => shown.has(e.sketchId)), null);
}

export function profileRefOf(ref: EntityRef): ProfileRef | null {
  return ref.kind === "profile" ? { sketchId: ref.sketchId, regionId: ref.regionId } : null;
}

export const entityOf = (ref: ProfileRef): EntityRef => ({ kind: "profile", sketchId: ref.sketchId, regionId: ref.regionId });

/** The middle of the bounding box of an area's outer loop in sketch coordinates (where the arrow starts). */
export function profileCentre(profile: ProfileView): Vec2 {
  const loop = profile.loops[0] ?? profile.fill.positions;
  let minU = Infinity;
  let minV = Infinity;
  let maxU = -Infinity;
  let maxV = -Infinity;
  for (let i = 0; i + 1 < loop.length; i += 2) {
    const u = loop[i] ?? 0;
    const v = loop[i + 1] ?? 0;
    minU = Math.min(minU, u);
    maxU = Math.max(maxU, u);
    minV = Math.min(minV, v);
    maxV = Math.max(maxV, v);
  }
  return Number.isFinite(minU) ? [(minU + maxU) / 2, (minV + maxV) / 2] : [0, 0];
}

/**
 * The drag arrow of the extrude command: it starts in the middle of the area on the sketch plane and runs along the plane's normal.
 * Its length is what the dialog says: the signed distance for "one side"; for "symmetric" the dialog's total thickness is shared
 * over both sides, so the arrow shows the half that lies in front of the plane and a drag of it doubles back to the total.
 */
export function extrudeHandle(entry: CatalogueEntry, profile: ProfileView, signedMm: number, symmetric: boolean): ExtrudeHandle {
  const [u, v] = profileCentre(profile);
  const { origin, u: fu, v: fv, normal } = entry.frame;
  return {
    origin: [origin.x + u * fu.x + v * fv.x, origin.y + u * fu.y + v * fv.y, origin.z + u * fu.z + v * fv.z],
    direction: [normal.x, normal.y, normal.z],
    distance: symmetric ? Math.abs(signedMm) / 2 : signedMm,
  };
}

/** What the arrow reports as the dialog's signed distance: the half of a symmetric extrusion is doubled to the total. */
export const handleToDistance = (reported: number, symmetric: boolean): number => (symmetric ? reported * 2 : reported);

// --- faces of bodies as the input of the command ---------------------------------------------------------------------------------

/** The faces of the bodies as the last answer of the engine has them (the committed bodies, not the preview). */
export interface FaceBody {
  id: string;
  preview: boolean;
  faces: readonly { name: string; refName?: string | undefined; plane?: { point: { x: number; y: number; z: number }; normal: { x: number; y: number; z: number } } }[];
}

/**
 * A face by body id and stored name (its persistent name or its shorter reference name): its index in the body's faces (what the view calls
 * it) and its plane; null when it is not there.
 */
export function faceByName(bodies: readonly FaceBody[], face: { body: string; face: string }): { faceId: number; plane: FaceBody["faces"][number]["plane"] } | null {
  const body = bodies.find((b) => b.id === face.body && !b.preview);
  const faceId = body ? body.faces.findIndex((f) => isNamedBy(f, face.face)) : -1;
  return body && faceId >= 0 ? { faceId, plane: body.faces[faceId]!.plane } : null;
}

/**
 * A face of the view (body id and index in the body's faces) as a new reference stores it: the name a step keeps for it (its shorter
 * reference name where the engine gives one, else its persistent name) and its plane when it is flat. Undefined for a face of a preview body
 * or a body or index that is not there.
 */
export function faceReferenceOf(bodies: readonly FaceBody[], bodyId: string, faceId: number): { name: string; plane?: FaceBody["faces"][number]["plane"] } | undefined {
  const face = bodies.find((b) => b.id === bodyId && !b.preview)?.faces[faceId];
  return face ? { name: referenceName(face), ...(face.plane ? { plane: face.plane } : {}) } : undefined;
}

/**
 * The plane the arrow of a face extrusion stands on: the one the editor reports (for an existing step it is the face as it was before
 * the step, also when the step joined it away), else the face looked up on the body as it is now; null when neither is there (no arrow).
 */
export function inputFacePlane(reported: FaceBody["faces"][number]["plane"] | null, bodies: readonly FaceBody[], face: { body: string; face: string } | null): FaceBody["faces"][number]["plane"] | null {
  return reported ?? (face ? (faceByName(bodies, face)?.plane ?? null) : null);
}

/** Whether any body has a flat face to start an extrusion from (the toolbar offers the command then, also without a sketch). */
export const hasPlanarFace = (bodies: readonly FaceBody[]): boolean => bodies.some((b) => !b.preview && b.faces.some((f) => f.plane !== undefined));

/**
 * The drag arrow of a face extrusion: exactly one arrow, at the point the engine gives for the face, along the face's outward normal.
 * The distance is signed along the normal; for "symmetric" the arrow shows half of the total, like the arrow of a sketch area.
 */
export function faceHandle(plane: NonNullable<FaceBody["faces"][number]["plane"]>, signedMm: number, symmetric: boolean): ExtrudeHandle {
  return {
    origin: [plane.point.x, plane.point.y, plane.point.z],
    direction: [plane.normal.x, plane.normal.y, plane.normal.z],
    distance: symmetric ? Math.abs(signedMm) / 2 : signedMm,
  };
}
