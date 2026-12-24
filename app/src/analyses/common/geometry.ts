// Where a stored reference lies in the model that is shown: the plane or the direction a setting of an analysis entry names (the plane of a section, a
// pull direction), read from what the engine answered with the last rebuild. A reference that the model does not have gives null; nothing takes its
// place, and the entry says that it is missing. Pure functions.
import { applyDirection, applyPlacement, type Placement } from "../../assembly/placement.ts";
import { activePlaceOf } from "../../document/active-place.ts";
import { componentOfBody, ROOT_COMPONENT } from "../../document/components.ts";
import { expandPlaces, occurrencesOf } from "../../document/occurrences.ts";
import type { GeomRef, SectionPlane, SketchFeature, Vec3 } from "../../document/types.ts";
import type { StepStatus } from "../../engine/generated/protocol.ts";
import { isNamedBy } from "../../model/reference-names.ts";
import { originSketchFrame, sketchPlaneState } from "../../model/sketch-frames.ts";
import type { PickContext } from "../descriptor.ts";
import { committedBody } from "./surfaces.ts";

/** A plane: a point of it and its unit normal, in model coordinates (mm). */
export interface PlaneAt {
  readonly point: Vec3;
  readonly normal: Vec3;
}

const AXES: Readonly<Record<"x" | "y" | "z", Vec3>> = { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } };

/** The unit vector along `v`; null for a vector without a direction. */
export function unitVector(v: Vec3): Vec3 | null {
  const length = Math.hypot(v.x, v.y, v.z);
  return length > 1e-12 && Number.isFinite(length) ? { x: v.x / length, y: v.y / length, z: v.z / length } : null;
}

const planeAt = (point: Vec3, normal: Vec3): PlaneAt | null => {
  const unit = unitVector(normal);
  return unit && { point, normal: unit };
};

/** The answer for a step that worked; the datum and the frame of any other step do not count. */
const workedStep = (ctx: PickContext, id: string): StepStatus | undefined => ctx.view.steps.find((s) => s.featureId === id && (s.state === "ok" || s.state === "warning"));

/** A face or an edge by the name a reference stores: the exact name, the short one, or the only piece left of it (the name with #1, #2 ... appended). */
function partByName<P extends { name: string; refName?: string }>(parts: readonly P[], name: string): P | undefined {
  const exact = parts.find((p) => isNamedBy(p, name));
  if (exact) return exact;
  const pieces = parts.filter((p) => p.name.startsWith(`${name}#`));
  return pieces.length === 1 ? pieces[0] : undefined;
}

/** The plane a reference stands for: an origin plane, a construction plane, a plane of a coordinate system, a flat face (its normal points out of the material) or a free plane. */
export function planeOfRef(ctx: PickContext, ref: GeomRef | SectionPlane): PlaneAt | null {
  switch (ref.kind) {
    case "free":
      return planeAt(ref.point, ref.normal);
    case "originPlane": {
      const frame = originSketchFrame(ref.plane);
      return { point: frame.origin, normal: frame.normal };
    }
    case "construction": {
      const datum = workedStep(ctx, ref.step)?.datum;
      return datum?.kind === "plane" && datum.direction ? planeAt(datum.origin, datum.direction) : null;
    }
    case "coordinateSystem": {
      const frame = workedStep(ctx, ref.step)?.frame;
      if (!frame) return null;
      if (ref.part === "xy") return planeAt(frame.origin, frame.normal);
      // The normals follow the origin planes: XZ looks along -Y, YZ along +X.
      if (ref.part === "xz") return planeAt(frame.origin, { x: -frame.v.x, y: -frame.v.y, z: -frame.v.z });
      return ref.part === "yz" ? planeAt(frame.origin, frame.u) : null;
    }
    case "bodyFace": {
      const body = committedBody(ctx.view, ref.face.body);
      const plane = body && partByName(body.faces, ref.face.face)?.plane;
      return plane ? planeAt(plane.point, plane.normal) : null;
    }
    case "bodyEdge":
    case "bodyVertex":
    case "originAxis":
    case "originPoint":
    case "sketchCurve":
    case "sketchPoint":
    case "curve3d":
      return null;
  }
}

/** Where the window works, for what depends on the place of a part: the component and the place of it (document/active-place.ts). Absent: the document itself. */
export interface WorkPlace {
  readonly activeComponent?: string;
  readonly activePlace?: string;
}

/** The component in whose coordinates a reference is stored; null for one that is in those of the document. The origin is the one of `origin`. */
function holderOf({ doc }: PickContext, ref: GeomRef | SectionPlane, origin: string): string | null {
  switch (ref.kind) {
    case "originPlane":
    case "originAxis":
    case "originPoint":
      return origin;
    case "bodyFace":
      return componentOfBody(doc, ref.face.body)?.id ?? null;
    case "construction":
    case "coordinateSystem":
      return doc.timeline.find((f) => f.id === ref.step)?.component ?? ROOT_COMPONENT;
    case "bodyEdge":
    case "bodyVertex":
    case "curve3d":
    case "free":
    case "sketchCurve":
    case "sketchPoint":
      return null;
  }
}

/** Where the coordinates of a component lie in the document: at the place that is worked at, or the one nearest to it; undefined when they are the document's own. */
export function placeOfSpace(doc: PickContext["doc"], component: string, activePlace = ""): Placement | undefined {
  if (occurrencesOf(doc).length === 0) return undefined;
  const path = activePlaceOf(doc, component, activePlace);
  return path === "" ? undefined : expandPlaces(doc).find((p) => p.path === path)?.at;
}

const movedPlane = (at: Placement | undefined, plane: PlaneAt): PlaneAt => {
  if (!at) return plane;
  const [x, y, z] = applyPlacement(at, [plane.point.x, plane.point.y, plane.point.z]);
  const [nx, ny, nz] = applyDirection(at, [plane.normal.x, plane.normal.y, plane.normal.z]);
  return { point: { x, y, z }, normal: { x: nx, y: ny, z: nz } };
};

/** The plane of a reference in the coordinates of the document, for what goes through several parts (a section). `origin` is the component whose origin planes are meant. */
export function planeInDocument(ctx: PickContext & WorkPlace, ref: GeomRef | SectionPlane, origin: string): PlaneAt | null {
  const plane = planeOfRef(ctx, ref);
  const holder = plane && holderOf(ctx, ref, origin);
  return plane && holder ? movedPlane(placeOfSpace(ctx.doc, holder, ctx.activePlace), plane) : plane;
}

/** The unit direction a reference stands for: the normal of a plane, or the direction of an axis, a straight edge or a sketch line. */
export function directionOfRef(ctx: PickContext, ref: GeomRef): Vec3 | null {
  const plane = planeOfRef(ctx, ref);
  if (plane) return plane.normal;
  switch (ref.kind) {
    case "originAxis":
      return AXES[ref.axis];
    case "construction": {
      const datum = workedStep(ctx, ref.step)?.datum;
      return datum?.kind === "axis" && datum.direction ? unitVector(datum.direction) : null;
    }
    case "coordinateSystem": {
      const frame = workedStep(ctx, ref.step)?.frame;
      return frame ? (ref.part === "x" ? unitVector(frame.u) : ref.part === "y" ? unitVector(frame.v) : ref.part === "z" ? unitVector(frame.normal) : null) : null;
    }
    case "bodyEdge": {
      const body = committedBody(ctx.view, ref.edge.body);
      const edge = body && partByName(body.edges, ref.edge.edge);
      // Only an edge the engine calls a line has a direction; its polyline runs from one end to the other.
      if (!body || !edge || edge.curve !== "line" || edge.pointCount < 2) return null;
      const at = (i: number): Vec3 => ({ x: body.mesh.edgePoints[i * 3]!, y: body.mesh.edgePoints[i * 3 + 1]!, z: body.mesh.edgePoints[i * 3 + 2]! });
      const from = at(edge.pointStart), to = at(edge.pointStart + edge.pointCount - 1);
      return unitVector({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
    }
    case "sketchCurve":
      return sketchLineDirection(ctx, ref.sketch, ref.curve);
    case "bodyFace":
    case "bodyVertex":
    case "originPlane":
    case "originPoint":
    case "sketchPoint":
    case "curve3d":
      return null;
  }
}

function sketchLineDirection(ctx: PickContext, sketch: string, curve: string): Vec3 | null {
  const step = ctx.doc.timeline.find((f): f is SketchFeature => f.type === "sketch" && f.id === sketch);
  const line = step?.sketch.lines.find((l) => l.id === curve);
  if (!step || !line) return null;
  const plane = sketchPlaneState(step, ctx.view.steps);
  const a = step.sketch.points.find((p) => p.id === line.p1);
  const b = step.sketch.points.find((p) => p.id === line.p2);
  if (plane.state !== "resolved" || !a || !b) return null;
  const { u, v } = plane.frame;
  const du = b.x - a.x, dv = b.y - a.y;
  return unitVector({ x: u.x * du + v.x * dv, y: u.y * du + v.y * dv, z: u.z * du + v.z * dv });
}
