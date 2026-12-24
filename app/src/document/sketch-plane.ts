// The plane of a sketch: an origin plane or a planar face of a body (BodyFacePlaneRef). For a face the engine works out the
// sketch frame at every rebuild from the face as it is just before the sketch step, with the up direction the sketch stored when
// it was created; this file holds the same rule, so the app can store that up direction when a sketch is created and tests can
// hold both sides to the shared table (tests/fixtures/engine/face-sketch-frames.json). The rule:
//
//   n = outward unit normal of the face, p = a point of its plane
//   origin o = n (n . p)                      the model origin moved perpendicularly onto the plane
//   v = normalize(up - (up . n) n)            up as seen in the plane
//   u = v x n                                 right-handed: n = u x v
//
// up is stored when the sketch is created (defaultSketchUp): a face within 1 degree of horizontal takes u along X (the top of a
// box is drawn like the plane xy, its underside with v along -Y); every other face takes up along Z, so v points up the face. When
// a later change turns the face so far that the stored up lies within 1 degree of its normal, the axes are chosen again by that
// rule (the engine warns with sketch_plane_turned).
//
// A sketch on a plane of a coordinate system has another rule (coordinateSystemFrame): the origin of the coordinate system is the sketch origin, and
// the axes are those of the origin plane of the same name, carried into it (shared table tests/fixtures/engine/coordinate-system-frames.json).
//
// The plane of a step is an origin plane, a planar face of a body, the plane of a construction step or a plane of a coordinate system; the rules that tell them apart (where the
// frame comes from, which steps the plane needs, what it is called) are in kinds/plane-ref.ts and re-exported here, so no caller asks
// `plane.kind === "bodyFace"` itself.
//
// Pure functions, tested in Node.
import { bodiesBefore } from "./extrude-input.ts";
import { stepOfName } from "./kinds/geom-ref.ts";
import { constructionPlaneRef, coordinateSystemPlaneRef, planeBody } from "./kinds/plane-ref.ts";
import { stepProblems } from "./step-problems.ts";
import type { BodyFacePlaneRef, BodyFaceRef, CoordinateSystemPlaneRef, HalfCubeDocument, PlaneRef, Vec3 } from "./types.ts";

/** One degree: the tolerance of "horizontal" and of an up direction that has turned onto the normal. */
const COS_1_DEG = Math.cos(Math.PI / 180);
const SIN_1_DEG = Math.sin(Math.PI / 180);

const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec3, b: Vec3): Vec3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const scale = (a: Vec3, k: number): Vec3 => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);
const finite = (a: Vec3): boolean => Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(a.z);

function normalize(a: Vec3, what: string): Vec3 {
  const l = length(a);
  if (!finite(a) || !(l > 0)) throw new RangeError(`${what} must be a finite vector other than 0, got (${a.x}, ${a.y}, ${a.z}).`);
  return scale(a, 1 / l);
}

/** The part of a in the plane with unit normal n. */
const inPlane = (a: Vec3, n: Vec3): Vec3 => sub(a, scale(n, dot(a, n)));

const X: Vec3 = { x: 1, y: 0, z: 0 };
const Z: Vec3 = { x: 0, y: 0, z: 1 };

/**
 * The up direction a new sketch on a face with this outward normal stores (a unit vector in the plane). Throws a RangeError for a
 * normal that is 0 or not finite.
 */
export function defaultSketchUp(normal: Vec3): Vec3 {
  const n = normalize(normal, "The normal of a face");
  if (Math.abs(n.z) >= COS_1_DEG) {
    // Horizontal: u along X, v = n x u (+Y on the top side, -Y on the underside).
    const u = normalize(inPlane(X, n), "The X axis in the plane of the face");
    return cross(n, u);
  }
  return normalize(inPlane(Z, n), "The Z axis in the plane of the face");
}

/** The frame of a sketch (as StepStatus.frame and sketch.solve carry it). */
export interface SketchFrame {
  origin: Vec3;
  u: Vec3;
  v: Vec3;
  normal: Vec3;
}

/**
 * The sketch frame on a face from a point of its plane, its outward normal and the stored up direction. turned: up lay within 1
 * degree of the normal, so the axes were chosen again by defaultSketchUp (the engine's warning sketch_plane_turned). Throws a
 * RangeError for a normal or up that is 0 or not finite (the engine refuses such a document).
 */
export function faceSketchFrame(point: Vec3, normal: Vec3, up: Vec3): { frame: SketchFrame; turned: boolean } {
  const n = normalize(normal, "The normal of a face");
  const unitUp = normalize(up, "The up direction of a sketch");
  let w = inPlane(unitUp, n);
  const turned = length(w) < SIN_1_DEG;
  if (turned) w = inPlane(defaultSketchUp(n), n);
  const v = normalize(w, "The up direction in the plane");
  const u = cross(v, n);
  return { frame: { origin: scale(n, dot(n, point)), u, v, normal: n }, turned };
}

/**
 * The frame of a sketch on a plane of a coordinate system, from the frame the engine reports for that step (StepStatus.frame: its origin, u = X,
 * v = Y, normal = Z): xy has u X, v Y, normal Z; xz u X, v Z, normal -Y; yz u Y, v Z, normal X. All three are right-handed and have the origin of the
 * coordinate system as their origin.
 */
export function coordinateSystemFrame(system: SketchFrame, part: CoordinateSystemPlaneRef["part"]): SketchFrame {
  const { origin, u: x, v: y, normal: z } = system;
  switch (part) {
    case "xy":
      return { origin, u: x, v: y, normal: z };
    case "xz":
      // Written as 0 - y so that an axis component of 0 does not become -0.
      return { origin, u: x, v: z, normal: sub({ x: 0, y: 0, z: 0 }, y) };
    case "yz":
      return { origin, u: y, v: z, normal: x };
  }
}

/** The plane of a new sketch on a body face with this outward normal (the up direction of the rule stored with it). */
export function bodyFacePlane(face: BodyFaceRef, normal: Vec3): BodyFacePlaneRef {
  return { kind: "bodyFace", face: { body: face.body, face: face.face }, up: defaultSketchUp(normal) };
}

/**
 * The plane of a new sketch that lies where an existing sketch lies: an origin plane as it is; a body face checked like a chosen face
 * (checkFace throws when the face cannot carry a sketch) but with the up direction the existing sketch stores, so both sketches have the
 * same axes and equal sketch coordinates are equal points in space.
 */
export function copiedSketchPlane(source: PlaneRef, checkFace: (face: BodyFaceRef) => PlaneRef): PlaneRef {
  switch (source.kind) {
    case "originPlane":
      return { kind: "originPlane", plane: source.plane };
    // The plane of a construction step needs no check here: it is copied with the up direction of the existing sketch.
    case "construction":
      return constructionPlaneRef(source.step, source.up);
    // A plane of a coordinate system has the axes of the coordinate system; nothing to check or carry over.
    case "coordinateSystem":
      return coordinateSystemPlaneRef(source.step, source.part);
    case "bodyFace": {
      const checked = checkFace(source.face);
      return checked.kind === "bodyFace" ? { ...checked, face: { ...source.face }, up: { ...source.up } } : checked;
    }
  }
}

/** The body whose face a sketch lies on, or null for a sketch on an origin plane or a construction plane. */
export const sketchPlaneBody = planeBody;

/**
 * The step that made a face, read from its persistent name (step id : role : origin, e.g. f12:side:l7): faces are named after the
 * step that made them, and a join keeps the names of the faces it leaves whole.
 */
export const faceStepOf = stepOfName;

/** Why a body face cannot carry the sketch at this place of the timeline, or null when it can (as far as the document tells). */
export type FacePlaneRefusal = "bodyNotBefore" | "faceNotBefore";

/**
 * Whether a body face can be the plane of the sketch step featureId (null: a new sketch at the end of the timeline). The body must
 * be made by an earlier step, and the face, by its name, by a step before the sketch: the engine looks the face up on the body as
 * it is just before the sketch step, so a face a later step made is not there yet. Whether the face really exists then, and is
 * planar, only the engine knows (reference_lost, reference_ambiguous, face_not_planar); this check only refuses what the document
 * already rules out.
 */
export function facePlaneRefusal(doc: Pick<HalfCubeDocument, "timeline" | "components">, featureId: string | null, face: BodyFaceRef, newIn: string | null): FacePlaneRefusal | null {
  if (!bodiesBefore(doc, featureId, newIn).includes(face.body)) return "bodyNotBefore";
  const at = featureId === null ? doc.timeline.length : doc.timeline.findIndex((f) => f.id === featureId);
  const end = at < 0 ? doc.timeline.length : at;
  const maker = faceStepOf(face.face);
  return doc.timeline.slice(0, end).some((f) => f.id === maker) ? null : "faceNotBefore";
}

/**
 * What is wrong with the sketch planes of a document, one text per problem with its path (empty: every sketch on a body face names
 * a body that an earlier step creates, every sketch on a construction plane a constructionPlane step before it, and an up direction other
 * than 0). Call it only for a document that matches the schema; the engine checks the same and answers bad_document.
 */
export function sketchPlaneProblems(doc: Pick<HalfCubeDocument, "timeline" | "components">): string[] {
  return stepProblems(doc, "sketch");
}

export { isOriginPlane, planeBody, planeConstructionStep, planeKey, planeNeedsFrame, planeNeeds, planeRefs, constructionPlaneRef, coordinateSystemPlaneRef, usableUp } from "./kinds/plane-ref.ts";
