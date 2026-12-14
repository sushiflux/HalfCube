// What a selection field for a plane, an axis, a point or a curve (a GeomRef of the document) does in the frame: which kinds of thing the
// view offers for it, what a pick of the view turns into, and what the stored reference is called in the field. Pure functions, tested in
// Node; the frame draws the field (fields.tsx), the command owns the pick (which entities are in the view, what a click does).
//
// A pick is turned into the reference the step stores AT ONCE, while the view still shows the model it was made in: the id of a corner is
// only its index in the engine's answer of that moment (EntityRef { kind: "vertex" }), so storing the id and looking it up later would name
// another corner after the next rebuild. The persistent name does not change.
import { CONSTRUCTION_STEP_TYPE, COORDINATE_SYSTEM_PART_WANT, geomRefFits } from "../../document/kinds/geom-ref.ts";
import type { GeomWant } from "../../document/kinds/types.ts";
import type { GeomRef } from "../../document/types.ts";
import { entityGeomRef, type VertexBody } from "../../model/body-vertices.ts";
import { coordinateSystemPartOfRef } from "../../viewport/construction-pick.ts";
import { originAxisOfRef, originPointOfRef } from "../../viewport/construction.ts";
import { sketchPointOfRef } from "../../viewport/sketch-point.ts";
import type { EntityRef } from "../../viewport/types.ts";
import type { PickFieldSpec, PickKind } from "./types.ts";

/** The pick kind of the field that takes what: an axis, a plane, a point (an edge's centre, a corner, a sketch point) or a curve. */
export const PICK_KIND_OF_WANT: Readonly<Record<GeomWant, PickKind>> = { plane: "plane", axis: "axis", point: "point", curve: "curve" };

/**
 * The kinds of thing the view offers for a field, besides what the kind itself names: a plane can be a face, an axis an edge or a sketch line
 * (a sketch curve serves an axis as a line; a curve that is not one is the step's refusal, never filtered here), a point a corner, and
 * construction geometry of the right type serves all three. A corner field (`corner`) offers corners only.
 */
export function acceptedPickKinds(want: GeomWant, corner = false): PickKind[] {
  if (corner) return ["vertex"];
  switch (want) {
    case "plane":
      return ["plane", "face"];
    case "axis":
      return ["axis", "edge", "curve"];
    case "point":
      return ["point", "vertex", "edge"];
    case "curve":
      return ["curve", "edge"];
  }
}

/** The kinds of entity of the view a pick kind stands for (the filters of the view are switched on for these). */
export const ENTITY_KINDS_OF_PICK: Readonly<Record<PickKind, readonly EntityRef["kind"][]>> = {
  profile: ["profile"],
  face: ["face"],
  edge: ["edge"],
  body: ["body"],
  axis: ["construction"],
  plane: ["plane", "construction"],
  point: ["construction", "sketchPoint"],
  vertex: ["vertex"],
  curve: ["sketch"],
};

/** The entity kinds the view has to offer for a list of pick kinds, each once, in the order of the list. */
export function entityKindsOf(kinds: readonly PickKind[]): EntityRef["kind"][] {
  return [...new Set(kinds.flatMap((k) => ENTITY_KINDS_OF_PICK[k]))];
}

/** Why a pick does not become a reference. */
export type PickRefusal =
  /** The kind of thing is none the field can take (a face for an axis, a body for a point). */
  | "wrongKind"
  /** A construction step of another type than the field takes (an axis where a plane is asked for). */
  | "wrongConstruction"
  /** The pick names a corner that is not in the model the view shows any more, or a thing the host cannot name. */
  | "unknown";

export type GeomPickResult = { ok: true; geom: GeomRef } | { ok: false; refusal: PickRefusal };

/** What the host knows that the frame does not: the names of faces, edges and sketch elements the view hands out by number. */
export interface GeomPickHost {
  /** The bodies of the model the view shows now (their corners carry the persistent names). */
  bodies: readonly VertexBody[];
  /** The type of an earlier step by its id (a construction step is told apart by it), or undefined when there is none. */
  stepType(id: string): string | undefined;
  /** The reference of a face, an edge or a sketch element of the view, or null when it has none; absent: such picks are not offered. */
  lookup?(ref: Extract<EntityRef, { kind: "face" | "edge" | "sketch" }>): GeomRef | null;
}

/**
 * The reference a pick of the view stands for in a field that takes `want`. Origin planes, corners and construction geometry are turned here
 * (a corner by its persistent name, immediately); a face, an edge or a sketch element by the host's lookup. A kind of thing that cannot serve
 * the field is refused with the reason, so the field can say it.
 */
export function pickGeomRef(ref: EntityRef, want: GeomWant, host: GeomPickHost): GeomPickResult {
  const fit = (geom: GeomRef | null): GeomPickResult => {
    if (geom === null) return { ok: false, refusal: "unknown" };
    return geomRefFits(geom, want) ? { ok: true, geom } : { ok: false, refusal: "wrongKind" };
  };
  switch (ref.kind) {
    case "plane":
      return fit({ kind: "originPlane", plane: ref.plane });
    case "vertex":
      return fit(entityGeomRef(ref, host.bodies));
    case "construction": {
      // The origin axes and the origin point are no steps (reserved ids "origin:x|y|z", "origin:point"): they are told apart before the step lookup.
      const origin = originAxisOfRef(ref) ?? originPointOfRef(ref);
      if (origin) return fit(origin);
      // A part of a coordinate system is what its name says: a plane, an axis or a point, and nothing else.
      const part = coordinateSystemPartOfRef(ref);
      if (part) return COORDINATE_SYSTEM_PART_WANT[part.part] === want ? { ok: true, geom: part } : { ok: false, refusal: want === "curve" ? "wrongKind" : "wrongConstruction" };
      if (want === "curve") return { ok: false, refusal: "wrongKind" };
      const type = host.stepType(ref.stepId);
      if (type === undefined) return { ok: false, refusal: "unknown" };
      if (type !== CONSTRUCTION_STEP_TYPE[want]) return { ok: false, refusal: "wrongConstruction" };
      return fit(entityGeomRef(ref, host.bodies));
    }
    case "sketchPoint":
      return fit(sketchPointOfRef(ref));
    case "face":
    case "edge":
    case "sketch":
      return host.lookup ? fit(host.lookup(ref)) : { ok: false, refusal: "wrongKind" };
    case "body":
    case "component":
    case "profile":
      return { ok: false, refusal: "wrongKind" };
  }
}

/**
 * The kinds the view offers for a direction input (a draft's pull direction, the view direction of a silhouette split): a plane or a face (its
 * normal), or an axis, an edge or a sketch line (its direction). Pass them as `accepts` of geomPickField (want "plane"); the document check's twin is
 * directionWant (document/kinds/geom-ref.ts).
 */
export const DIRECTION_PICK_KINDS: readonly PickKind[] = ["plane", "face", "axis", "edge", "curve"];

/**
 * The reference a pick of the view stands for in a direction field: a plane first (an origin plane, a construction plane, a body face), else an
 * axis (an origin axis, a construction axis, a straight edge or sketch line). When neither fits, the refusal of the plane reading is the answer.
 */
export function pickDirectionRef(ref: EntityRef, host: GeomPickHost): GeomPickResult {
  const asPlane = pickGeomRef(ref, "plane", host);
  if (asPlane.ok) return asPlane;
  const asAxis = pickGeomRef(ref, "axis", host);
  return asAxis.ok ? asAxis : asPlane;
}

/** What the field shows for a stored reference: the names the host gives (bodies, construction steps) and the words of the frame. */
export interface GeomWords {
  bodyName(id: string): string;
  stepName(id: string): string;
  /** The word of a kind of part ("Ecke", "Kante", "Fläche"). */
  kindWord(kind: "vertex" | "edge" | "face"): string;
  /** The name of an origin plane, axis or point ("XY", "X-Achse", "Ursprung"). */
  originName(ref: Extract<GeomRef, { kind: "originPlane" | "originAxis" | "originPoint" }>): string;
  /** A sketch element ("Skizze1 · Linie l3"): the host knows the names. */
  sketchName(sketch: string, element: string): string;
  /** A part of a coordinate system by the system and the part ("Koordinatensystem1, XY-Ebene"), never by the words of the origin planes. */
  systemPartName(step: string, part: Extract<GeomRef, { kind: "coordinateSystem" }>["part"]): string;
}

/** The text of a stored reference in its field: "Ecke · Körper1", the name of a construction step, "XY". */
export function geomRefText(ref: GeomRef, words: GeomWords): string {
  switch (ref.kind) {
    case "originPlane":
    case "originAxis":
    case "originPoint":
      return words.originName(ref);
    case "construction":
      return words.stepName(ref.step);
    case "bodyFace":
      return `${words.kindWord("face")} · ${words.bodyName(ref.face.body)}`;
    case "bodyEdge":
      return `${words.kindWord("edge")} · ${words.bodyName(ref.edge.body)}`;
    case "bodyVertex":
      return `${words.kindWord("vertex")} · ${words.bodyName(ref.vertex.body)}`;
    case "sketchCurve":
      return words.sketchName(ref.sketch, ref.curve);
    case "sketchPoint":
      return words.sketchName(ref.sketch, ref.point);
    case "coordinateSystem":
      return words.systemPartName(ref.step, ref.part);
    case "curve3d":
      return words.stepName(ref.step);
  }
}

/** The texts of the references a step stores in a field, in order; a field that is not set gives none. */
export const chosenTexts = (refs: readonly (GeomRef | undefined)[], words: GeomWords): string[] => refs.flatMap((r) => (r ? [geomRefText(r, words)] : []));

/** What a selection field built by geomPickField takes: a reference want, or a plain face or edge of a body (stored as a name by the step itself). */
export type PickWant = GeomWant | "face" | "edge";

/**
 * The selection field of a plane, axis, point or curve input (or, with `corner`, a corner input), or of a face or an edge: the one place that
 * decides kind, filter and symbol. A face field takes faces only and an edge field edges only (no stand-ins such as an edge for an axis).
 */
export function geomPickField(args: {
  id: string;
  label: string;
  want: PickWant;
  /** A corner input ("Ecke"): only corners of bodies are offered. */
  corner?: boolean;
  multiple?: boolean;
  /** The text of each chosen reference, in the order of the choice (chosenTexts). */
  chosen: readonly string[];
  emptyText: string;
  onClear?: () => void;
  tip?: string;
  testId?: string;
  lost?: PickFieldSpec["lost"];
  /** The row keeps its room and is invisible while true (FieldBase.hidden). */
  hidden?: boolean;
  /** With `hidden`: the row takes no room at all (FieldBase.collapse), for a field that belongs to one mode of the function. */
  collapse?: boolean;
  /** The kinds the view offers where a step takes fewer than the want's usual ones (the hole's points: sketch curves, no body edges). */
  accepts?: readonly PickKind[];
}): PickFieldSpec {
  const { want, corner = false, multiple, onClear, tip, testId, lost, hidden, collapse, accepts } = args;
  const plain = want === "face" || want === "edge";
  return {
    type: "pick",
    id: args.id,
    label: args.label,
    kind: plain ? want : corner ? "vertex" : PICK_KIND_OF_WANT[want],
    accepts: accepts ?? (plain ? [want] : acceptedPickKinds(want, corner)),
    ...(hidden !== undefined ? { hidden } : {}),
    ...(collapse ? { collapse } : {}),
    ...(multiple ? { multiple: true } : {}),
    chosen: args.chosen,
    emptyText: args.emptyText,
    ...(onClear ? { onClear } : {}),
    ...(tip ? { tip } : {}),
    ...(testId ? { testId } : {}),
    ...(lost ? { lost } : {}),
  };
}
