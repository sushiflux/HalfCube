// What a click in the 3D view is for the tool "Verbinden": a point on a part of the active component, turned at once into the side of a connection (the way to the
// part from the space of the connection, and the face, edge or corner by the persistent name a step stores). Only what the view can tell is decided here: a flat or
// round face, a straight or round edge and a corner serve; whether the engine finds the exact axis is its answer when the connection is worked out. Pure, tested
// in Node.
import { spaceLookup } from "../../document/joints.ts";
import { componentOfBody } from "../../document/components.ts";
import { occurrencesOf } from "../../document/occurrences.ts";
import type { Feature, GeomRef, HalfCubeDocument, JointSide } from "../../document/types.ts";
import { entityGeomRef } from "../../model/body-vertices.ts";
import type { BodyView } from "../../model/editors.ts";
import { placeNames } from "../../model/occurrence-edit.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { polylineIsStraight } from "../construction-common/pick.ts";
import { storedFaceName } from "../common/part-name.ts";

/** What the click reads: the bodies of the shown model, the document and where the active component is worked on. */
export interface JointPickWorld {
  readonly bodies: readonly BodyView[];
  readonly doc: Pick<HalfCubeDocument, "components" | "occurrences" | "timeline">;
  /** The active component: the folder the connection goes into, and its space the one it works in. */
  readonly component: string;
  /** The place path of the active component ("" at the top, "i7/i3" inside a part). */
  readonly place: string;
}

/** A point of a connection: its side, the part it lies on (null: the geometry of the space itself, which never moves), and how to say and mark it. */
export interface JointPoint {
  readonly side: JointSide;
  /** The occurrence of the part in the space of the connection; null for geometry of the space itself. */
  readonly part: string | null;
  /** The name of the part as the browser shows it. */
  readonly partName: string;
  /** The part is held where it is (or is the space itself). */
  readonly fixed: boolean;
  readonly what: "face" | "edge" | "vertex";
  /** The click as the view had it, to mark it with the selection look. */
  readonly mark: EntityRef;
  /** The place path of the click, for the mark. */
  readonly path: string;
}

/** Why a click gives no point: it lies outside the active component, or on something a connection cannot sit on. */
export type JointPickRefusal = "outside" | "unsuitable";

export type JointPick = { ok: true; point: JointPoint } | { ok: false; refusal: JointPickRefusal };

const ROUND_FACES = new Set(["cylinder", "cone", "sphere", "torus"]);

/** The reference of what was clicked, when a connection can sit on it. */
function refOf(ref: EntityRef, bodies: readonly BodyView[], timeline: readonly Feature[]): { geom: GeomRef; what: JointPoint["what"] } | null {
  if (ref.kind !== "face" && ref.kind !== "edge" && ref.kind !== "vertex") return null;
  const body = bodies.find((b) => b.id === ref.bodyId && !b.preview);
  if (!body || body.kind === "mesh") return null;
  switch (ref.kind) {
    case "face": {
      const face = body.faces[ref.faceId];
      if (!face || !(face.plane || ROUND_FACES.has(face.surface))) return null;
      return { geom: { kind: "bodyFace", face: { body: body.id, face: storedFaceName(face.refName ?? face.name, timeline) } }, what: "face" };
    }
    case "edge": {
      const edge = body.edges[ref.edgeId];
      if (!edge) return null;
      // The engine tells the kind of the edge's curve; an older one does not, then only the polyline says "straight".
      const straight = edge.curve !== undefined ? edge.curve === "line" : polylineIsStraight(body.mesh.edgePoints, edge.pointStart, edge.pointCount);
      if (!straight && edge.curve !== "circle" && edge.curve !== "ellipse") return null;
      return { geom: { kind: "bodyEdge", edge: { body: body.id, edge: edge.refName ?? edge.name } }, what: "edge" };
    }
    case "vertex": {
      const geom = entityGeomRef(ref, [body]);
      return geom ? { geom, what: "vertex" } : null;
    }
  }
}

/** The occurrence ids of a place path below the active place, or null when the path does not lie in it. */
export function pathBelow(path: string, place: string): string[] | null {
  if (place === "") return path === "" ? [] : path.split("/");
  if (path === place) return [];
  return path.startsWith(`${place}/`) ? path.slice(place.length + 1).split("/") : null;
}

/** What a click of the view is as a point of a connection in the active component. `path` is the place path of the click (assembly/scene-adapter.ts pathOfClick). */
export function jointPick(ref: EntityRef, path: string, world: JointPickWorld): JointPick {
  const below = pathBelow(path, world.place);
  if (below === null) return { ok: false, refusal: "outside" };
  const space = spaceLookup(world.doc)(world.component);
  // Geometry of the space itself: a body whose component shares the space of the connection.
  if (below.length === 0 && ref.kind !== "plane") {
    const bodyId = "bodyId" in ref ? ref.bodyId : undefined;
    const holder = bodyId !== undefined ? componentOfBody(world.doc, bodyId) : undefined;
    if (!holder || spaceLookup(world.doc)(holder.id) !== space) return { ok: false, refusal: "outside" };
  }
  const found = refOf(ref, world.bodies, world.doc.timeline);
  if (!found) return { ok: false, refusal: "unsuitable" };
  const occurrences = new Map(occurrencesOf(world.doc).map((o) => [o.id, o]));
  const part = below[0] ?? null;
  const occurrence = part === null ? undefined : occurrences.get(part);
  if (part !== null && !occurrence) return { ok: false, refusal: "outside" };
  const partName =
    occurrence !== undefined
      ? (placeNames(world.doc).get(occurrence.id) ?? occurrence.component)
      : (world.doc.components.find((c) => c.id === world.component)?.name ?? world.component);
  return {
    ok: true,
    point: { side: { path: below, ref: found.geom }, part, partName, fixed: occurrence === undefined || occurrence.fixed === true, what: found.what, mark: ref, path },
  };
}

/** Why two points cannot make a connection: they lie on the same part, or both parts are held. */
export type PairRefusal = "samePart" | "bothFixed";

/** Which side moves for the two points (the first one clicked is meant to move; when it is held, the other one comes to it). */
export function pairOf(moving: JointPoint, target: JointPoint): { ok: true; moves: "a" | "b" } | { ok: false; refusal: PairRefusal } {
  if (moving.part === target.part) return { ok: false, refusal: "samePart" };
  if (moving.fixed && target.fixed) return { ok: false, refusal: "bothFixed" };
  // a is the point it goes to, b the point on the part that moves; a held first part stays and the other one comes to it.
  return { ok: true, moves: moving.fixed ? "a" : "b" };
}
