// The ways a construction plane, axis or point is made (packages 4n-1 and 4n-2) as data the dialog, the commands and the tests share: which
// references each way needs (its slots, with what each slot takes and which things of the view are offered for it), which value it has, how
// the chosen references and the value become the step's definition, and the other way round for a step being edited. Pure functions, run in
// Node.
import type { GeomWant } from "../../document/kinds/types.ts";
import type {
  BodyEdgeRef,
  BodyFaceRef,
  ConstructionAxisFeature,
  ConstructionPlaneFeature,
  ConstructionPointFeature,
  GeomRef,
  Quantity,
} from "../../document/types.ts";
import { FEATURE_START_LENGTH } from "../../ui/feature-dialog/defaults.ts";
import { acceptedPickKinds, entityKindsOf } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";

export const PLANE_METHODS = ["offset", "angle", "midplane", "threePoints"] as const;
export const AXIS_METHODS = ["faceAxis", "edge", "twoPoints"] as const;
export const POINT_METHODS = ["vertex"] as const;
export type PlaneMethod = (typeof PLANE_METHODS)[number];
export type AxisMethod = (typeof AXIS_METHODS)[number];
export type PointMethod = (typeof POINT_METHODS)[number];
export type DatumMethod = PlaneMethod | AxisMethod | PointMethod;

export type PlaneDefinition = ConstructionPlaneFeature["definition"];
export type AxisDefinition = ConstructionAxisFeature["definition"];
export type PointDefinition = ConstructionPointFeature["definition"];

/** The references of a definition by the name of their field. */
export type SlotKey = "plane" | "axis" | "plane1" | "plane2" | "face" | "edge" | "point1" | "point2" | "point3" | "vertex";
export type DatumRefs = Partial<Record<SlotKey, GeomRef>>;

/** One reference a method needs: its field, what it must be, and the things of the view offered for it. */
export interface DatumSlot {
  key: SlotKey;
  want: GeomWant;
  entities: readonly EntityRef["kind"][];
  /** A corner input: only corners of bodies are offered (the field says "Ecke"). */
  corner?: boolean;
}

/** The number a method has: an offset's distance or an angle. */
export interface DatumValue {
  kind: "length" | "angle";
  /** The field of the definition, also the path of its slot for formulas (definition.<field>). */
  field: "distance" | "angle";
  /** What a new step starts with (E106: a length starts at 10 mm, selected). */
  start: Quantity;
}

/** A plane: an origin plane, a construction plane or a flat body face (the shared kinds of a plane field). */
const PLANE_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("plane"));
/** An axis to turn a plane around: a construction axis, an origin axis, a straight body edge or a sketch line (the shared kinds of an axis field). */
const AXIS_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("axis"));
/** A point: a corner of a body or a construction point (the origin point is not a thing of the view; the dialog offers it as a choice). */
const POINT_ENTITIES: readonly EntityRef["kind"][] = ["vertex", "construction"];

const pointSlot = (key: "point1" | "point2" | "point3"): DatumSlot => ({ key, want: "point", entities: POINT_ENTITIES });

const SLOTS: Readonly<Record<DatumMethod, readonly DatumSlot[]>> = {
  offset: [{ key: "plane", want: "plane", entities: PLANE_ENTITIES }],
  angle: [
    { key: "axis", want: "axis", entities: AXIS_ENTITIES },
    { key: "plane", want: "plane", entities: PLANE_ENTITIES },
  ],
  midplane: [
    { key: "plane1", want: "plane", entities: PLANE_ENTITIES },
    { key: "plane2", want: "plane", entities: PLANE_ENTITIES },
  ],
  threePoints: [pointSlot("point1"), pointSlot("point2"), pointSlot("point3")],
  faceAxis: [{ key: "face", want: "axis", entities: ["face"] }],
  edge: [{ key: "edge", want: "axis", entities: ["edge"] }],
  twoPoints: [pointSlot("point1"), pointSlot("point2")],
  vertex: [{ key: "vertex", want: "point", entities: ["vertex"], corner: true }],
};

/** The angle a new plane at an angle starts with: square to its reference plane, the most common use. */
export const START_ANGLE: Quantity = { value: 90, unit: "deg" };

export const slotsOf = (method: DatumMethod): readonly DatumSlot[] => SLOTS[method];

/** The things of the view a method offers for its references, each once. */
export const entitiesOf = (method: DatumMethod): EntityRef["kind"][] => [...new Set(SLOTS[method].flatMap((s) => s.entities))];

export function valueOf(method: DatumMethod): DatumValue | null {
  if (method === "offset") return { kind: "length", field: "distance", start: { ...FEATURE_START_LENGTH } };
  if (method === "angle") return { kind: "angle", field: "angle", start: { ...START_ANGLE } };
  return null;
}

export const isPlaneMethod = (method: DatumMethod): method is PlaneMethod => (PLANE_METHODS as readonly string[]).includes(method);
export const isAxisMethod = (method: DatumMethod): method is AxisMethod => (AXIS_METHODS as readonly string[]).includes(method);
export const isPointMethod = (method: DatumMethod): method is PointMethod => (POINT_METHODS as readonly string[]).includes(method);

/** The step kind a method makes. */
export const typeOfMethod = (method: DatumMethod): "constructionPlane" | "constructionAxis" | "constructionPoint" =>
  isPlaneMethod(method) ? "constructionPlane" : isAxisMethod(method) ? "constructionAxis" : "constructionPoint";

/**
 * Whether the method builds on points, which only a body gives (a corner, or a construction point made at one) besides the origin: with no body
 * in the document there is nothing to choose, and the tool says so instead of opening a dialog that cannot be finished.
 */
export const needsBody = (method: DatumMethod): boolean => method !== "offset" && method !== "angle" && method !== "midplane";

/** The definition of a plane from the chosen references and the value; null while a reference or the value is missing. */
export function planeDefinition(method: PlaneMethod, refs: DatumRefs, value: Quantity | null): PlaneDefinition | null {
  switch (method) {
    case "offset":
      return refs.plane && value ? { kind: "offset", plane: refs.plane, distance: value } : null;
    case "angle":
      return refs.axis && refs.plane && value ? { kind: "angle", axis: refs.axis, plane: refs.plane, angle: value } : null;
    case "midplane":
      return refs.plane1 && refs.plane2 ? { kind: "midplane", plane1: refs.plane1, plane2: refs.plane2 } : null;
    case "threePoints":
      return refs.point1 && refs.point2 && refs.point3 ? { kind: "threePoints", points: [refs.point1, refs.point2, refs.point3] } : null;
  }
}

/** The definition of an axis from the chosen references; null while one is missing or of the wrong kind. */
export function axisDefinition(method: AxisMethod, refs: DatumRefs): AxisDefinition | null {
  if (method === "faceAxis") return refs.face?.kind === "bodyFace" ? { kind: "faceAxis", face: { ...refs.face.face } } : null;
  if (method === "twoPoints") return refs.point1 && refs.point2 ? { kind: "twoPoints", point1: refs.point1, point2: refs.point2 } : null;
  return refs.edge?.kind === "bodyEdge" ? { kind: "edge", edge: { ...refs.edge.edge } } : null;
}

/** The definition of a point from the chosen corner; null while it is missing or no corner. */
export function pointDefinition(_method: PointMethod, refs: DatumRefs): PointDefinition | null {
  return refs.vertex?.kind === "bodyVertex" ? { kind: "vertex", vertex: { ...refs.vertex.vertex } } : null;
}

/** What a step stores, as the dialog shows it: its method, its references and its value. Null for a step this version cannot open. */
export interface DatumForm {
  method: DatumMethod;
  refs: DatumRefs;
  value: Quantity | null;
}

export function formOfPlane(definition: PlaneDefinition): DatumForm | null {
  switch (definition.kind) {
    case "offset":
      return { method: "offset", refs: { plane: definition.plane }, value: definition.distance };
    case "angle":
      return { method: "angle", refs: { axis: definition.axis, plane: definition.plane }, value: definition.angle };
    case "midplane":
      return { method: "midplane", refs: { plane1: definition.plane1, plane2: definition.plane2 }, value: null };
    case "threePoints": {
      // A document with another number of points is refused by the document check; such a step is not opened here.
      const [point1, point2, point3] = definition.points;
      return definition.points.length === 3 && point1 && point2 && point3 ? { method: "threePoints", refs: { point1, point2, point3 }, value: null } : null;
    }
    // The definitions of Block 6 have no dialog yet (package P2-B6): a step made one of these ways is not opened.
    case "tangent":
    case "tangentAngle":
    case "normalToCurve":
    case "twoLines":
    case "alongPath":
      return null;
  }
}

export function formOfAxis(definition: AxisDefinition): DatumForm | null {
  switch (definition.kind) {
    case "faceAxis":
      return { method: "faceAxis", refs: { face: faceGeom(definition.face) }, value: null };
    case "edge":
      return { method: "edge", refs: { edge: edgeGeom(definition.edge) }, value: null };
    case "twoPoints":
      return { method: "twoPoints", refs: { point1: definition.point1, point2: definition.point2 }, value: null };
    // Block 6, not opened yet (package P2-B6).
    case "normalToFace":
    case "twoPlanes":
      return null;
  }
}

export function formOfPoint(definition: PointDefinition): DatumForm | null {
  // Only the point at a vertex has a dialog yet; the definitions of Block 6 are not opened (package P2-B6).
  if (definition.kind !== "vertex") return null;
  return { method: "vertex", refs: { vertex: { kind: "bodyVertex", vertex: { body: definition.vertex.body, vertex: definition.vertex.vertex } } }, value: null };
}

export const faceGeom = (face: BodyFaceRef): GeomRef => ({ kind: "bodyFace", face: { body: face.body, face: face.face } });
export const edgeGeom = (edge: BodyEdgeRef): GeomRef => ({ kind: "bodyEdge", edge: { body: edge.body, edge: edge.edge } });

/**
 * Which slot a picked thing goes to. `asPlane`, `asAxis` and `asPoint` are what the pick is as a plane, as an axis and as a point (absent: it
 * cannot be one; a flat face is only a plane, a round face only an axis, a corner or a construction point only a point; the caller decides
 * that). A plane goes to the plane slot of the method (the first of two that is empty, else the second), an axis to its axis slot, a point to
 * the first point slot that is empty (else the last: choosing another corner replaces the newest); a face axis takes only a face, an edge axis
 * only an edge, a point at a corner only a corner. Null: the method has no slot for it.
 */
export function slotForPick(method: DatumMethod, refs: DatumRefs, pick: { asPlane?: GeomRef; asAxis?: GeomRef; asPoint?: GeomRef }): { key: SlotKey; geom: GeomRef } | null {
  const { asPlane, asAxis, asPoint } = pick;
  switch (method) {
    case "offset":
      return asPlane ? { key: "plane", geom: asPlane } : null;
    case "angle":
      if (asAxis && !asPlane) return { key: "axis", geom: asAxis };
      if (asPlane && !asAxis) return { key: "plane", geom: asPlane };
      if (asAxis && asPlane) return refs.axis ? { key: "plane", geom: asPlane } : { key: "axis", geom: asAxis };
      return null;
    case "midplane":
      return asPlane ? { key: refs.plane1 ? "plane2" : "plane1", geom: asPlane } : null;
    case "threePoints":
    case "twoPoints": {
      if (!asPoint) return null;
      const keys = pointKeys(method);
      return { key: keys.find((k) => !refs[k]) ?? keys[keys.length - 1]!, geom: asPoint };
    }
    case "faceAxis":
      return asAxis?.kind === "bodyFace" ? { key: "face", geom: asAxis } : null;
    case "edge":
      return asAxis?.kind === "bodyEdge" ? { key: "edge", geom: asAxis } : null;
    case "vertex":
      return asPoint?.kind === "bodyVertex" ? { key: "vertex", geom: asPoint } : null;
  }
}

/** The point slots of a method that takes points in a list, in order. */
export function pointKeys(method: DatumMethod): readonly ("point1" | "point2" | "point3")[] {
  return method === "threePoints" ? ["point1", "point2", "point3"] : method === "twoPoints" ? ["point1", "point2"] : [];
}

/** Whether the origin point is chosen as one of the points of a method. */
export const hasOriginPoint = (method: DatumMethod, refs: DatumRefs): boolean => pointKeys(method).some((k) => refs[k]?.kind === "originPoint");

/**
 * The references with the origin point switched: chosen again it is taken away; otherwise it becomes the first point that is not chosen yet
 * (else the last, like any other pick). The dialog offers it as a choice besides the pick in the view.
 */
export function toggleOriginPoint(method: DatumMethod, refs: DatumRefs): DatumRefs {
  const keys = pointKeys(method);
  if (keys.length === 0) return refs;
  const next: DatumRefs = { ...refs };
  const held = keys.find((k) => refs[k]?.kind === "originPoint");
  if (held) {
    delete next[held];
    return next;
  }
  next[keys.find((k) => !refs[k]) ?? keys[keys.length - 1]!] = { kind: "originPoint" };
  return next;
}

/** Whether two references name the same thing. */
export function sameGeom(a: GeomRef | undefined, b: GeomRef | undefined): boolean {
  return a !== undefined && b !== undefined && JSON.stringify(a) === JSON.stringify(b);
}
