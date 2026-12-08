// The plane of a step that stands on a plane (a sketch, a box, a coil): an origin plane, a planar face of a body, the plane of an earlier
// construction step, or a plane of an earlier coordinate system. The variants differ in three things only, and this file answers each in one place, so no caller asks
// `plane.kind === "bodyFace"` itself (document/sketch-plane.ts re-exports these as the helpers of the sketch plane):
//
//   - where its frame comes from: an origin plane has a fixed one; every other plane has the one the engine works out at every rebuild
//     (StepStatus.frame), which sketch.solve needs sent along;
//   - which earlier steps it cannot exist without: the step that makes the body and the step the face name starts with, or the
//     construction step or the coordinate system;
//   - what it is called: the body a face belongs to, or the construction step or coordinate system.
//
// Pure functions, run in Node.
import type { CoordinateSystemPlaneRef, PlaneRef, Vec3 } from "../types.ts";
import { stepOfName } from "./geom-ref.ts";

/** An origin plane: its frame is fixed and the engine needs nothing sent. */
export const isOriginPlane = (plane: PlaneRef): plane is Extract<PlaneRef, { kind: "originPlane" }> => plane.kind === "originPlane";

/** A plane whose frame the engine works out at every rebuild (StepStatus.frame): a body face, a construction plane or a plane of a coordinate system. */
export const planeNeedsFrame = (plane: PlaneRef): boolean => plane.kind !== "originPlane";

/** The body whose face the plane is, or null for an origin plane and a construction plane. */
export const planeBody = (plane: PlaneRef): string | null => (plane.kind === "bodyFace" ? plane.face.body : null);

/** The construction step whose plane this is (a construction plane or a coordinate system), or null. */
export const planeConstructionStep = (plane: PlaneRef): string | null => (plane.kind === "construction" || plane.kind === "coordinateSystem" ? plane.step : null);

/**
 * The earlier steps the plane cannot exist without: for a face the step that makes the body and the step the face name starts with, for a
 * construction plane its step, none for an origin plane. creatorOf: the step that makes a body (undefined: no component lists it).
 */
export function planeNeeds(plane: PlaneRef, creatorOf: (body: string) => string | undefined): (string | undefined)[] {
  if (plane.kind === "bodyFace") return [creatorOf(plane.face.body), stepOfName(plane.face.face)];
  if (plane.kind === "construction" || plane.kind === "coordinateSystem") return [plane.step];
  return [];
}

/** What a problem of the plane names (Problem.refs): the body and the face, or the construction step; none for an origin plane. */
export function planeRefs(plane: PlaneRef): string[] {
  if (plane.kind === "bodyFace") return [plane.face.body, plane.face.face];
  if (plane.kind === "construction" || plane.kind === "coordinateSystem") return [plane.step];
  return [];
}

/** A text equal for equal plane references (the same origin plane, face or construction plane with the same up direction). */
export function planeKey(plane: PlaneRef): string {
  if (plane.kind === "originPlane") return `origin:${plane.plane}`;
  if (plane.kind === "construction") return JSON.stringify(["construction", plane.step, plane.up.x, plane.up.y, plane.up.z]);
  if (plane.kind === "coordinateSystem") return JSON.stringify(["coordinateSystem", plane.step, plane.part]);
  return JSON.stringify(["face", plane.face.body, plane.face.face, plane.up.x, plane.up.y, plane.up.z]);
}

/** The plane of a new step on the plane of an earlier construction step, with the up direction the rule for a new sketch stores. */
export function constructionPlaneRef(step: string, up: Vec3): PlaneRef {
  return { kind: "construction", step, up: { ...up } };
}

/** The plane of a new step on a plane of an earlier coordinate system: it has that system's axes, so no up direction is stored. */
export function coordinateSystemPlaneRef(step: string, part: CoordinateSystemPlaneRef["part"]): CoordinateSystemPlaneRef {
  return { kind: "coordinateSystem", step, part };
}

const finite = (a: Vec3): boolean => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

/** Whether an up direction can be used: finite and not the zero vector. */
export const usableUp = (up: Vec3): boolean => finite(up) && Math.hypot(up.x, up.y, up.z) > 0;
