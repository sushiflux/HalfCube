// The ways a construction plane, axis or point is made (the basic and the extended ways) as data the dialog, the commands and the tests share: which
// references each way needs (its slots, with what each slot takes and which things of the view are offered for it), which value it has, how
// the chosen references and the value become the step's definition, and the other way round for a step being edited. Pure functions, run in
// Node.
//
// A method is named like its definition's `kind`, except where a plane and a point share the word: `planeAlongPath` and `pointAlongPath` both
// make a definition of the kind `alongPath` (typeOfMethod tells which step). Whether the engine builds a way yet is not decided here but in
// ready.ts (the switch: the lists in ready-planes.ts, ready-axes.ts and ready-points.ts); nothing in this file hides a method.
import type {
  BodyEdgeRef,
  BodyFaceRef,
  ConstructionAxisFeature,
  ConstructionPlaneFeature,
  ConstructionPointFeature,
  GeomRef,
  Quantity,
  Scalar,
} from "../../document/types.ts";
import { FEATURE_START_LENGTH } from "../../ui/feature-dialog/defaults.ts";
import { acceptedPickKinds, entityKindsOf, type PickWant } from "../../ui/feature-dialog/geom-pick.ts";
import type { EntityRef } from "../../viewport/types.ts";
import { CHAIN_PICK_KINDS, isChainRef } from "../common/chain-pick.ts";

/** The basic ways: the only ones the command interface (scripts, tests) names; the extended ways have no command parameters yet. */
export const BASE_PLANE_METHODS = ["offset", "angle", "midplane", "threePoints"] as const;
export const BASE_AXIS_METHODS = ["faceAxis", "edge", "twoPoints"] as const;
export const BASE_POINT_METHODS = ["vertex"] as const;

/** The extended ways (the engine answers unsupported_feature for a way until its engine side is built). */
export const BLOCK6_PLANE_METHODS = ["tangent", "tangentAngle", "normalToCurve", "twoLines", "planeAlongPath"] as const;
export const BLOCK6_AXIS_METHODS = ["normalToFace", "twoPlanes"] as const;
export const BLOCK6_POINT_METHODS = ["at", "twoCurves", "threePlanes", "curvePlane", "pointAlongPath"] as const;

export const PLANE_METHODS = [...BASE_PLANE_METHODS, ...BLOCK6_PLANE_METHODS] as const;
export const AXIS_METHODS = [...BASE_AXIS_METHODS, ...BLOCK6_AXIS_METHODS] as const;
export const POINT_METHODS = [...BASE_POINT_METHODS, ...BLOCK6_POINT_METHODS] as const;
export type PlaneMethod = (typeof PLANE_METHODS)[number];
export type AxisMethod = (typeof AXIS_METHODS)[number];
export type PointMethod = (typeof POINT_METHODS)[number];
export type DatumMethod = PlaneMethod | AxisMethod | PointMethod;

export type PlaneDefinition = ConstructionPlaneFeature["definition"];
export type AxisDefinition = ConstructionAxisFeature["definition"];
export type PointDefinition = ConstructionPointFeature["definition"];

const BLOCK6_METHODS: ReadonlySet<string> = new Set<string>([...BLOCK6_PLANE_METHODS, ...BLOCK6_AXIS_METHODS, ...BLOCK6_POINT_METHODS]);
/** The method is one of the extended ways (its picks, its fields and its readiness differ from the basic ways). */
export const isBlock6Method = (method: DatumMethod): boolean => BLOCK6_METHODS.has(method);

/** The references of a definition by the name of their field. A reference that is a list (the path) is `path`; every other one is a single GeomRef. */
export type RefKey =
  | "plane"
  | "axis"
  | "plane1"
  | "plane2"
  | "plane3"
  | "face"
  | "edge"
  | "point"
  | "point1"
  | "point2"
  | "point3"
  | "vertex"
  | "curve"
  | "curve1"
  | "curve2"
  | "line1"
  | "line2";
export type SlotKey = RefKey | "path";
export type DatumRefs = Partial<Record<RefKey, GeomRef>> & { path?: GeomRef[] };

/** One reference a method needs: its field, what it must be, and the things of the view offered for it. */
export interface DatumSlot {
  key: SlotKey;
  want: PickWant;
  entities: readonly EntityRef["kind"][];
  /** A corner input: only corners of bodies are offered (the field says "Ecke"). */
  corner?: boolean;
  /** The slot holds a chain of curves in click order (the path), not a single reference. */
  list?: true;
}

/** What a number of a method is: a length, an angle, or a plain number (the share of a path). */
export type DatumNumberKind = "length" | "angle" | "scalar";

/** A value as the definition stores it: a quantity (length, angle) or a scalar (a fraction). */
export type DatumNumber = Quantity | Scalar;

/** The number a method has: an offset's distance, an angle, or where along a path. */
export interface DatumValue {
  kind: DatumNumberKind;
  /** The field of the definition: its last key, which also names the number's text keys. */
  field: "distance" | "angle" | "fraction";
  /** Where the field sits in the definition, for formulas (definition.<path>): "distance", "angle", "position/fraction" or "position/distance". */
  path: string;
  /** What a new step starts with (E106: a length starts at 10 mm, selected). */
  start: DatumNumber;
}

/** How the position along a path is given: as a share of its length (the start) or as a distance from its start. */
export type PathMode = "fraction" | "distance";

/** What a method has besides references and one number: the way the path position is given, the path turned round, and which crossing (counted from 0). */
export interface DatumExtras {
  position: PathMode;
  flip: boolean;
  which: number;
}

/** What a new step starts with (the share 0.5 of the path, the first crossing). */
export const START_EXTRAS: DatumExtras = { position: "fraction", flip: false, which: 0 };

/** A plane: an origin plane, a construction plane or a flat body face (the shared kinds of a plane field). */
const PLANE_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("plane"));
/** An axis to turn a plane around: a construction axis, an origin axis, a straight body edge or a sketch line (the shared kinds of an axis field). */
const AXIS_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("axis"));
/** A point: a corner of a body or a construction point (the origin point is not a thing of the view; the dialog offers it as a choice). */
const POINT_ENTITIES: readonly EntityRef["kind"][] = ["vertex", "construction"];
/** An extended point: also a sketch point and the centre of a circular edge (the engine takes both as a point). */
const GEOM_POINT_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("point"));
/** What "point at" takes besides: a sketch circle, arc or ellipse (its centre) and a sphere or torus face (its centre). */
const CENTRE_ENTITIES: readonly EntityRef["kind"][] = [...new Set<EntityRef["kind"]>([...GEOM_POINT_ENTITIES, "sketch", "face"])];
/** A curve: a sketch curve or an edge of a body. */
const CURVE_ENTITIES: readonly EntityRef["kind"][] = entityKindsOf(acceptedPickKinds("curve"));

const pointSlot = (key: "point1" | "point2" | "point3"): DatumSlot => ({ key, want: "point", entities: POINT_ENTITIES });
const planeSlot = (key: RefKey): DatumSlot => ({ key, want: "plane", entities: PLANE_ENTITIES });
const curveSlot = (key: RefKey): DatumSlot => ({ key, want: "curve", entities: CURVE_ENTITIES });
const lineSlot = (key: RefKey): DatumSlot => ({ key, want: "axis", entities: AXIS_ENTITIES });
const faceSlot = (): DatumSlot => ({ key: "face", want: "face", entities: ["face"] });
const geomPointSlot = (entities: readonly EntityRef["kind"][] = GEOM_POINT_ENTITIES): DatumSlot => ({ key: "point", want: "point", entities });
/** The path: the links are picked in the view in order (steps/common/chain-pick.ts: curves of sketches and edges of bodies). */
const pathSlot = (): DatumSlot => ({ key: "path", want: "curve", entities: CHAIN_PICK_KINDS, list: true });

const SLOTS: Readonly<Record<DatumMethod, readonly DatumSlot[]>> = {
  offset: [planeSlot("plane")],
  angle: [lineSlot("axis"), planeSlot("plane")],
  midplane: [planeSlot("plane1"), planeSlot("plane2")],
  threePoints: [pointSlot("point1"), pointSlot("point2"), pointSlot("point3")],
  tangent: [faceSlot(), geomPointSlot()],
  tangentAngle: [faceSlot(), planeSlot("plane")],
  normalToCurve: [curveSlot("curve"), geomPointSlot()],
  twoLines: [lineSlot("line1"), lineSlot("line2")],
  planeAlongPath: [pathSlot()],
  faceAxis: [{ key: "face", want: "axis", entities: ["face"] }],
  edge: [{ key: "edge", want: "axis", entities: ["edge"] }],
  twoPoints: [pointSlot("point1"), pointSlot("point2")],
  normalToFace: [faceSlot(), geomPointSlot()],
  twoPlanes: [planeSlot("plane1"), planeSlot("plane2")],
  vertex: [{ key: "vertex", want: "point", entities: ["vertex"], corner: true }],
  at: [geomPointSlot(CENTRE_ENTITIES)],
  twoCurves: [curveSlot("curve1"), curveSlot("curve2")],
  threePlanes: [planeSlot("plane1"), planeSlot("plane2"), planeSlot("plane3")],
  curvePlane: [curveSlot("curve"), planeSlot("plane")],
  pointAlongPath: [pathSlot()],
};

/** The angle a new plane at an angle starts with: square to its reference plane, the most common use. */
export const START_ANGLE: Quantity = { value: 90, unit: "deg" };
/** The share of a path a new datum along it starts at: halfway. */
export const START_FRACTION: Scalar = { value: 0.5 };

export const slotsOf = (method: DatumMethod): readonly DatumSlot[] => SLOTS[method];

/** The things of the view a method offers for its references, each once. */
export const entitiesOf = (method: DatumMethod): EntityRef["kind"][] => [...new Set(SLOTS[method].flatMap((s) => s.entities))];

/** The method has a path (a chain of curves picked in order) and a position along it. */
export const hasPath = (method: DatumMethod): boolean => method === "planeAlongPath" || method === "pointAlongPath";
/** The method picks one of several crossings (counted from 0). */
export const hasWhich = (method: DatumMethod): boolean => method === "twoCurves" || method === "curvePlane";

/**
 * The number a method has, or null when it has none. A way along a path has the position in the mode given (default: the share), the others
 * ignore `mode`.
 */
export function valueOf(method: DatumMethod, mode: PathMode = "fraction"): DatumValue | null {
  if (method === "offset") return { kind: "length", field: "distance", path: "distance", start: { ...FEATURE_START_LENGTH } };
  if (method === "angle" || method === "tangentAngle") return { kind: "angle", field: "angle", path: "angle", start: { ...START_ANGLE } };
  if (hasPath(method)) {
    return mode === "fraction"
      ? { kind: "scalar", field: "fraction", path: "position/fraction", start: { ...START_FRACTION } }
      : { kind: "length", field: "distance", path: "position/distance", start: { ...FEATURE_START_LENGTH } };
  }
  return null;
}

export const isPlaneMethod = (method: DatumMethod): method is PlaneMethod => (PLANE_METHODS as readonly string[]).includes(method);
export const isAxisMethod = (method: DatumMethod): method is AxisMethod => (AXIS_METHODS as readonly string[]).includes(method);
export const isPointMethod = (method: DatumMethod): method is PointMethod => (POINT_METHODS as readonly string[]).includes(method);

/** The step kind a method makes. */
export const typeOfMethod = (method: DatumMethod): "constructionPlane" | "constructionAxis" | "constructionPoint" =>
  isPlaneMethod(method) ? "constructionPlane" : isAxisMethod(method) ? "constructionAxis" : "constructionPoint";

/**
 * Whether every thing the method can be given comes from a body (a face, an edge or a corner), which only a model gives: with no body in the
 * document there is nothing to choose, and the tool says so instead of opening a dialog that cannot be finished. A way that also takes things
 * that need no body (planes and axes of the origin or of construction steps, curves and points of a sketch) is free of the check.
 */
export const needsBody = (method: DatumMethod): boolean => {
  switch (method) {
    case "offset":
    case "angle":
    case "midplane":
    case "normalToCurve":
    case "twoLines":
    case "planeAlongPath":
    case "twoPlanes":
    case "at":
    case "twoCurves":
    case "threePlanes":
    case "curvePlane":
    case "pointAlongPath":
      return false;
    case "threePoints":
    case "tangent":
    case "tangentAngle":
    case "faceAxis":
    case "edge":
    case "twoPoints":
    case "normalToFace":
    case "vertex":
      return true;
  }
};

const isQuantity = (value: DatumNumber | null | undefined, unit: Quantity["unit"]): value is Quantity => value !== null && value !== undefined && "unit" in value && value.unit === unit;
const isScalar = (value: DatumNumber | null | undefined): value is Scalar => value !== null && value !== undefined && !("unit" in value);

type AlongPathPosition = Extract<PlaneDefinition, { kind: "alongPath" }>["position"];

/** The position along a path from the number and the mode; null when the number is of the other kind. */
function pathPosition(value: DatumNumber | null, mode: PathMode): AlongPathPosition | null {
  if (mode === "fraction") return isScalar(value) ? { mode: "fraction", fraction: value } : null;
  return isQuantity(value, "mm") ? { mode: "distance", distance: value } : null;
}

const faceRefOf = (geom: GeomRef | undefined): BodyFaceRef | null => (geom?.kind === "bodyFace" ? { body: geom.face.body, face: geom.face.face } : null);
const chainOfRefs = (refs: DatumRefs): GeomRef[] | null => (refs.path && refs.path.length > 0 && refs.path.every(isChainRef) ? [...refs.path] : null);

/** The definition of a plane from the chosen references and the value; null while a reference or the value is missing. */
export function planeDefinition(method: PlaneMethod, refs: DatumRefs, value: DatumNumber | null, extras: DatumExtras = START_EXTRAS): PlaneDefinition | null {
  switch (method) {
    case "offset":
      return refs.plane && isQuantity(value, "mm") ? { kind: "offset", plane: refs.plane, distance: value } : null;
    case "angle":
      return refs.axis && refs.plane && isQuantity(value, "deg") ? { kind: "angle", axis: refs.axis, plane: refs.plane, angle: value } : null;
    case "midplane":
      return refs.plane1 && refs.plane2 ? { kind: "midplane", plane1: refs.plane1, plane2: refs.plane2 } : null;
    case "threePoints":
      return refs.point1 && refs.point2 && refs.point3 ? { kind: "threePoints", points: [refs.point1, refs.point2, refs.point3] } : null;
    case "tangent": {
      const face = faceRefOf(refs.face);
      return face && refs.point ? { kind: "tangent", face, point: refs.point } : null;
    }
    case "tangentAngle": {
      const face = faceRefOf(refs.face);
      return face && refs.plane && isQuantity(value, "deg") ? { kind: "tangentAngle", face, plane: refs.plane, angle: value } : null;
    }
    case "normalToCurve":
      return refs.curve && refs.point ? { kind: "normalToCurve", curve: refs.curve, point: refs.point } : null;
    case "twoLines":
      return refs.line1 && refs.line2 ? { kind: "twoLines", line1: refs.line1, line2: refs.line2 } : null;
    case "planeAlongPath": {
      const path = chainOfRefs(refs);
      const position = pathPosition(value, extras.position);
      return path && position ? { kind: "alongPath", path, position, ...(extras.flip ? { flip: true as const } : {}) } : null;
    }
  }
}

/** The definition of an axis from the chosen references; null while one is missing or of the wrong kind. */
export function axisDefinition(method: AxisMethod, refs: DatumRefs): AxisDefinition | null {
  switch (method) {
    case "faceAxis":
      return refs.face?.kind === "bodyFace" ? { kind: "faceAxis", face: { ...refs.face.face } } : null;
    case "twoPoints":
      return refs.point1 && refs.point2 ? { kind: "twoPoints", point1: refs.point1, point2: refs.point2 } : null;
    case "edge":
      return refs.edge?.kind === "bodyEdge" ? { kind: "edge", edge: { ...refs.edge.edge } } : null;
    case "normalToFace": {
      const face = faceRefOf(refs.face);
      return face && refs.point ? { kind: "normalToFace", face, point: refs.point } : null;
    }
    case "twoPlanes":
      return refs.plane1 && refs.plane2 ? { kind: "twoPlanes", plane1: refs.plane1, plane2: refs.plane2 } : null;
  }
}

/** The definition of a point from the chosen references (and the number and extras of the ways that have them); null while one is missing or of the wrong kind. */
export function pointDefinition(method: PointMethod, refs: DatumRefs, value: DatumNumber | null = null, extras: DatumExtras = START_EXTRAS): PointDefinition | null {
  switch (method) {
    case "vertex":
      return refs.vertex?.kind === "bodyVertex" ? { kind: "vertex", vertex: { ...refs.vertex.vertex } } : null;
    case "at":
      return refs.point ? { kind: "at", point: refs.point } : null;
    case "twoCurves":
      // `which` is written only when it is not the first crossing (absent: 0).
      return refs.curve1 && refs.curve2 ? { kind: "twoCurves", curve1: refs.curve1, curve2: refs.curve2, ...(extras.which > 0 ? { which: extras.which } : {}) } : null;
    case "threePlanes":
      return refs.plane1 && refs.plane2 && refs.plane3 ? { kind: "threePlanes", planes: [refs.plane1, refs.plane2, refs.plane3] } : null;
    case "curvePlane":
      return refs.curve && refs.plane ? { kind: "curvePlane", curve: refs.curve, plane: refs.plane, ...(extras.which > 0 ? { which: extras.which } : {}) } : null;
    case "pointAlongPath": {
      const path = chainOfRefs(refs);
      const position = pathPosition(value, extras.position);
      return path && position ? { kind: "alongPath", path, position, ...(extras.flip ? { flip: true as const } : {}) } : null;
    }
  }
}

/** What a step stores, as the dialog shows it: its method, its references and its value (and, for the ways that have them, the extras). Null for a step this version cannot open. */
export interface DatumForm {
  method: DatumMethod;
  refs: DatumRefs;
  value: DatumNumber | null;
  /** Only a way along a path or one with several crossings has it. */
  extras?: Partial<DatumExtras>;
}

/** The mode and number a stored position along a path has. */
function positionForm(position: AlongPathPosition): { value: DatumNumber; position: PathMode } {
  return position.mode === "fraction" ? { value: position.fraction, position: "fraction" } : { value: position.distance, position: "distance" };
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
    case "tangent":
      return { method: "tangent", refs: { face: faceGeom(definition.face), point: definition.point }, value: null };
    case "tangentAngle":
      return { method: "tangentAngle", refs: { face: faceGeom(definition.face), plane: definition.plane }, value: definition.angle };
    case "normalToCurve":
      return { method: "normalToCurve", refs: { curve: definition.curve, point: definition.point }, value: null };
    case "twoLines":
      return { method: "twoLines", refs: { line1: definition.line1, line2: definition.line2 }, value: null };
    case "alongPath": {
      const form = positionForm(definition.position);
      return { method: "planeAlongPath", refs: { path: [...definition.path] }, value: form.value, extras: { position: form.position, flip: definition.flip === true } };
    }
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
    case "normalToFace":
      return { method: "normalToFace", refs: { face: faceGeom(definition.face), point: definition.point }, value: null };
    case "twoPlanes":
      return { method: "twoPlanes", refs: { plane1: definition.plane1, plane2: definition.plane2 }, value: null };
  }
}

export function formOfPoint(definition: PointDefinition): DatumForm | null {
  switch (definition.kind) {
    case "vertex":
      return { method: "vertex", refs: { vertex: { kind: "bodyVertex", vertex: { body: definition.vertex.body, vertex: definition.vertex.vertex } } }, value: null };
    case "at":
      return { method: "at", refs: { point: definition.point }, value: null };
    case "twoCurves":
      return { method: "twoCurves", refs: { curve1: definition.curve1, curve2: definition.curve2 }, value: null, extras: { which: definition.which ?? 0 } };
    case "threePlanes": {
      // A document with another number of planes is refused by the document check; such a step is not opened here.
      const [plane1, plane2, plane3] = definition.planes;
      return definition.planes.length === 3 && plane1 && plane2 && plane3 ? { method: "threePlanes", refs: { plane1, plane2, plane3 }, value: null } : null;
    }
    case "curvePlane":
      return { method: "curvePlane", refs: { curve: definition.curve, plane: definition.plane }, value: null, extras: { which: definition.which ?? 0 } };
    case "alongPath": {
      const form = positionForm(definition.position);
      return { method: "pointAlongPath", refs: { path: [...definition.path] }, value: form.value, extras: { position: form.position, flip: definition.flip === true } };
    }
  }
}

export const faceGeom = (face: BodyFaceRef): GeomRef => ({ kind: "bodyFace", face: { body: face.body, face: face.face } });
export const edgeGeom = (edge: BodyEdgeRef): GeomRef => ({ kind: "bodyEdge", edge: { body: edge.body, edge: edge.edge } });

/** The surfaces of a face that a plane can touch along a straight line: only these take the angle form of the tangent plane. */
const LINE_TOUCH_SURFACES: ReadonlySet<string> = new Set(["cylinder", "cone"]);

/** What a pick of the view is, as far as the method asks (pick.ts datumPick): the reference by the role it could play. */
export interface DatumPickRoles {
  asPlane?: GeomRef;
  asAxis?: GeomRef;
  asPoint?: GeomRef;
  /** An edge of a body or a curve of a sketch (extended ways only). */
  asCurve?: GeomRef;
  /** A face of a body of any surface, with that surface (extended ways only). */
  asFace?: { geom: GeomRef; surface: string };
}

/** The point of a pick is one the basic ways take: a corner, a construction point, the origin, a sketch point or the origin of a coordinate system (not a circle's centre or a sphere's). */
const isPlainPoint = (geom: GeomRef | undefined): geom is GeomRef => geom !== undefined && (geom.kind === "bodyVertex" || geom.kind === "construction" || geom.kind === "originPoint" || geom.kind === "sketchPoint" || geom.kind === "coordinateSystem");

/**
 * Which slot a picked thing goes to. `asPlane`, `asAxis`, `asPoint`, `asCurve` and `asFace` are what the pick is as a plane, as an axis, as a
 * point, as a curve and as a face (absent: it cannot be one; a flat face is a plane, a round face an axis, a corner a point; the caller decides
 * that). A plane goes to the plane slot of the method (the first of several that is empty, else the last), an axis to its axis slot, a point to
 * the first point slot that is empty (else the last: choosing another corner replaces the newest); a face axis takes only a face, an edge axis
 * only an edge, a point at a corner only a corner. Where a thing can be two of what a method asks for (a circular edge is a curve and a centre,
 * a sphere is a face and a centre), the slot that is still empty takes it, the first one first. A path is picked as a chain (steps/common/
 * chain-pick.ts), never here. Null: the method has no slot for it.
 */
export function slotForPick(method: DatumMethod, refs: DatumRefs, pick: DatumPickRoles): { key: RefKey; geom: GeomRef } | null {
  const { asPlane, asAxis, asPoint, asCurve, asFace } = pick;
  // The first of two roles that is empty takes the pick; both full: the second one is replaced (like a point list).
  const twoRoles = (a: { key: RefKey; geom: GeomRef | undefined }, b: { key: RefKey; geom: GeomRef | undefined }): { key: RefKey; geom: GeomRef } | null => {
    if (a.geom && !refs[a.key]) return { key: a.key, geom: a.geom };
    if (b.geom && !refs[b.key]) return { key: b.key, geom: b.geom };
    if (b.geom) return { key: b.key, geom: b.geom };
    return a.geom ? { key: a.key, geom: a.geom } : null;
  };
  switch (method) {
    case "offset":
      return asPlane ? { key: "plane", geom: asPlane } : null;
    case "angle":
      if (asAxis && !asPlane) return { key: "axis", geom: asAxis };
      if (asPlane && !asAxis) return { key: "plane", geom: asPlane };
      if (asAxis && asPlane) return refs.axis ? { key: "plane", geom: asPlane } : { key: "axis", geom: asAxis };
      return null;
    case "midplane":
    case "twoPlanes":
      return asPlane ? { key: refs.plane1 ? "plane2" : "plane1", geom: asPlane } : null;
    case "threePlanes": {
      if (!asPlane) return null;
      const keys = ["plane1", "plane2", "plane3"] as const;
      return { key: keys.find((k) => !refs[k]) ?? "plane3", geom: asPlane };
    }
    case "threePoints":
    case "twoPoints": {
      // Only what these ways always took: a circle's or a sphere's centre is no choice here.
      if (!isPlainPoint(asPoint)) return null;
      const keys = pointKeys(method);
      return { key: keys.find((k) => !refs[k]) ?? keys[keys.length - 1]!, geom: asPoint };
    }
    case "faceAxis":
      return asAxis?.kind === "bodyFace" ? { key: "face", geom: asAxis } : null;
    case "edge":
      return asAxis?.kind === "bodyEdge" ? { key: "edge", geom: asAxis } : null;
    case "vertex":
      return asPoint?.kind === "bodyVertex" ? { key: "vertex", geom: asPoint } : null;
    case "tangent":
    case "normalToFace":
      return twoRoles({ key: "face", geom: asFace?.geom }, { key: "point", geom: asPoint });
    case "tangentAngle": {
      // The angle form touches along a line: a cylinder or a cone only (a flat face is the reference plane, a sphere has no line).
      const face = asFace && LINE_TOUCH_SURFACES.has(asFace.surface) ? asFace.geom : undefined;
      return twoRoles({ key: "face", geom: face }, { key: "plane", geom: asPlane });
    }
    case "normalToCurve":
      return twoRoles({ key: "curve", geom: asCurve }, { key: "point", geom: asPoint });
    case "twoLines":
      return asAxis ? { key: refs.line1 ? "line2" : "line1", geom: asAxis } : null;
    case "at":
      return asPoint ? { key: "point", geom: asPoint } : null;
    case "twoCurves":
      return asCurve ? { key: refs.curve1 ? "curve2" : "curve1", geom: asCurve } : null;
    case "curvePlane":
      return twoRoles({ key: "curve", geom: asCurve }, { key: "plane", geom: asPlane });
    case "planeAlongPath":
    case "pointAlongPath":
      return null;
  }
}

/** The point slots of a method that takes points in a list, in order. */
export function pointKeys(method: DatumMethod): readonly ("point1" | "point2" | "point3")[] {
  return method === "threePoints" ? ["point1", "point2", "point3"] : method === "twoPoints" ? ["point1", "point2"] : [];
}

/** Whether the reference of a slot is chosen (a path: at least one link). */
export const slotChosen = (refs: DatumRefs, slot: Pick<DatumSlot, "key">): boolean => (slot.key === "path" ? (refs.path?.length ?? 0) > 0 : refs[slot.key] !== undefined);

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
