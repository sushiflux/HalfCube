// The rules of a GeomRef (a plane, an axis or a point a step builds on): which kind of reference can serve which field, what the document
// check holds against one, and which earlier steps it cannot exist without. The twin of engine/src/features/geom_ref.cpp (checkGeomRef,
// geomNeeds); what only the geometry can tell (a face that is not planar, an edge that is not straight) is the engine's answer at the
// rebuild (face_not_planar, reference_unsuitable), never decided here.
import type { Feature, GeomRef, SketchData } from "../types.ts";
import type { GeomWant, StepCheck, WantOf } from "./types.ts";

/** The wants in the order dialogs and tables list them. */
export const GEOM_WANTS: readonly GeomWant[] = ["plane", "axis", "point", "curve"];

/**
 * Which wants a kind of reference can ever serve, before the document is looked at. A kind that never fits (an origin axis as a plane, a
 * vertex as an axis) is a mistake of the document, not of the geometry. A construction step serves exactly the want its own type makes
 * (checked against the step); a sketch curve serves an axis only as a line and a point only as the centre of a round curve (checked
 * against the sketch); a body face serves a point only as the centre of a sphere or torus (the engine's answer at the rebuild); a part of a
 * coordinate system serves exactly the want of its part (COORDINATE_SYSTEM_PART_WANT).
 */
export const GEOM_KIND_FITS: Readonly<Record<GeomRef["kind"], readonly GeomWant[]>> = {
  originPlane: ["plane"],
  originAxis: ["axis"],
  originPoint: ["point"],
  construction: ["plane", "axis", "point"],
  bodyFace: ["plane", "axis", "point"],
  bodyEdge: ["axis", "point", "curve"],
  bodyVertex: ["point"],
  sketchCurve: ["axis", "point", "curve"],
  sketchPoint: ["point"],
  coordinateSystem: ["plane", "axis", "point"],
  curve3d: ["curve"],
};

/** What each part of a coordinate system is: its three planes, its three axes and its origin. The twin of the engine's coordinateSystemPartWant. */
export const COORDINATE_SYSTEM_PART_WANT: Readonly<Record<Extract<GeomRef, { kind: "coordinateSystem" }>["part"], GeomWant>> = {
  xy: "plane",
  xz: "plane",
  yz: "plane",
  x: "axis",
  y: "axis",
  z: "axis",
  origin: "point",
};

/** Whether a reference of this kind can serve a field that takes `want`. */
export const geomRefFits = (ref: Pick<GeomRef, "kind">, want: GeomWant): boolean => GEOM_KIND_FITS[ref.kind].includes(want);

/** The step type that makes each kind of construction geometry. */
export const CONSTRUCTION_STEP_TYPE = { plane: "constructionPlane", axis: "constructionAxis", point: "constructionPoint" } as const;

const WANT_WORD: Readonly<Record<GeomWant, string>> = { plane: "a plane", axis: "an axis", point: "a point", curve: "a curve" };

const KIND_WORD: Readonly<Record<GeomRef["kind"], string>> = {
  originPlane: "an origin plane",
  originAxis: "an origin axis",
  originPoint: "the origin point",
  construction: "a construction step",
  bodyFace: "a body face",
  bodyEdge: "a body edge",
  bodyVertex: "a body vertex",
  sketchCurve: "a sketch curve",
  sketchPoint: "a sketch point",
  coordinateSystem: "a part of a coordinate system",
  curve3d: "a 3D curve",
};

/**
 * What a direction field (a draft's pull, a silhouette split's direction) takes: a plane (its normal) for an origin plane, a body face and a
 * construction plane, an axis (or a straight edge) for every other reference. The twin of the engine's checkDirectionRef.
 */
export const directionWant = (ref: GeomRef): WantOf => (check: StepCheck): GeomWant => {
  if (ref.kind === "originPlane" || ref.kind === "bodyFace") return "plane";
  if (ref.kind === "construction" && check.earlier.get(ref.step)?.type === CONSTRUCTION_STEP_TYPE.plane) return "plane";
  if (ref.kind === "coordinateSystem" && COORDINATE_SYSTEM_PART_WANT[ref.part] === "plane") return "plane";
  return "axis";
};

/**
 * What the references of an align step are: a plane, an axis or a point, told by `from`; `to` must be the same. Body edges and sketch curves
 * count as axes, a construction step by its type. The twin of the engine's alignWant.
 */
export const alignWant = (from: GeomRef): WantOf => (check: StepCheck): GeomWant => {
  switch (from.kind) {
    case "originPlane":
    case "bodyFace":
      return "plane";
    case "originPoint":
    case "bodyVertex":
    case "sketchPoint":
      return "point";
    case "construction": {
      const type = check.earlier.get(from.step)?.type;
      return type === CONSTRUCTION_STEP_TYPE.plane ? "plane" : type === CONSTRUCTION_STEP_TYPE.point ? "point" : "axis";
    }
    case "originAxis":
    case "bodyEdge":
    case "sketchCurve":
      return "axis";
    case "coordinateSystem":
      return COORDINATE_SYSTEM_PART_WANT[from.part];
    // A 3D curve is a curve and nothing else (GEOM_KIND_FITS), so as an axis it never fits: an align with one is refused with that reason, from or to, as the
    // engine refuses it (its alignWantOf answers an axis too). It is not "curve": to would then accept any sketch line or edge and the engine could not move onto it.
    case "curve3d":
      return "axis";
  }
};

/** The step a persistent name starts with (step id : role : origin, e.g. f12:side:l7); the whole name when it has no colon. */
export function stepOfName(name: string): string {
  const colon = name.indexOf(":");
  return colon < 0 ? name : name.slice(0, colon);
}

type CurveList = "lines" | "circles" | "arcs" | "ellipses" | "ellipseArcs" | "splines" | "conics";
const ANY_CURVE: readonly CurveList[] = ["lines", "circles", "arcs", "ellipses", "ellipseArcs", "splines", "conics"];
const ROUND_CURVE: readonly CurveList[] = ["circles", "arcs", "ellipses", "ellipseArcs"];

/**
 * An id of a sketch's fixed references (@origin, @axisU, @axisV) or of its projected geometry (@edge:, @vertex:, @center:). The engine works
 * these out at every rebuild; they are in none of the sketch's own lists, and a step refers only to those (engine/src/features/geom_ref.cpp
 * checkGeomRef refuses anything else with bad_document, which stops the whole rebuild). So a step never names one, except where it is told to
 * (allowProjected: the curves of a rib or a web, which the engine reads from the solved sketch; it answers reference_unsuitable with the reason
 * projected_curve_gone for one the sketch no longer projects).
 */
const isFixedReference = (id: string): boolean => id.startsWith("@");

const fixedReferenceText = (where: string, id: string, sketch: string, instead: string): string =>
  `${where} names "${id}", a projected or fixed reference of sketch ${sketch}, which is worked out at every rebuild and is no element of the sketch; a step cannot refer to it. Name ${instead} instead.`;

const sketchHas = (sketch: SketchData, lists: readonly CurveList[], id: string): boolean => lists.some((list) => (sketch[list] ?? []).some((c) => c.id === id));

/**
 * What is wrong with a reference in the document, one text per problem: a kind that can never serve the field, a construction step,
 * sketch or body that does not come earlier, a sketch element that is not there. `at` names the field ("document.timeline[4].axis").
 */
export function geomRefProblems(ref: GeomRef, want: GeomWant, at: string, step: string, check: StepCheck, allowProjected = false): string[] {
  const where = `${at} (${step})`;
  if (!geomRefFits(ref, want)) {
    return [`${where} is ${KIND_WORD[ref.kind]}, which is never ${WANT_WORD[want]}; this field needs ${WANT_WORD[want]}.`];
  }
  const out: string[] = [];
  const bodyProblem = (field: string, body: string, name: string, nameField: string): void => {
    if (!check.built.has(body)) out.push(`${at}.${field}.body (${step}) names the body "${body}", which no earlier step of the timeline creates.`);
    if (name === "") out.push(`${at}.${field}.${nameField} (${step}) is empty; a reference to a part of a body names it.`);
  };
  const sketchOf = (id: string): SketchData | null => {
    const s: Feature | undefined = check.earlier.get(id);
    if (s?.type === "sketch") return s.sketch;
    out.push(`${where} refers to "${id}", which is no sketch earlier in the timeline.`);
    return null;
  };
  switch (ref.kind) {
    case "originPlane":
    case "originAxis":
    case "originPoint":
      break;
    case "construction": {
      if (want === "curve") break;
      const type = CONSTRUCTION_STEP_TYPE[want];
      if (check.earlier.get(ref.step)?.type !== type) {
        out.push(`${where} refers to "${ref.step}", which is no ${type} step earlier in the timeline; this field needs ${WANT_WORD[want]}.`);
      }
      break;
    }
    case "bodyFace":
      bodyProblem("face", ref.face.body, ref.face.face, "face");
      break;
    case "bodyEdge":
      bodyProblem("edge", ref.edge.body, ref.edge.edge, "edge");
      break;
    case "bodyVertex":
      bodyProblem("vertex", ref.vertex.body, ref.vertex.vertex, "vertex");
      break;
    case "sketchCurve": {
      const sketch = sketchOf(ref.sketch);
      if (!sketch) break;
      if (allowProjected && want === "curve" && isFixedReference(ref.curve)) break;
      if (isFixedReference(ref.curve)) {
        out.push(fixedReferenceText(where, ref.curve, ref.sketch, want === "point" ? "a circle, arc, ellipse or ellipse arc of the sketch itself (its centre) or a corner of a body" : `a ${want === "axis" ? "line" : "curve"} of the sketch itself or an edge of a body`));
        break;
      }
      if (want === "axis" && !sketchHas(sketch, ["lines"], ref.curve)) out.push(`${where} names "${ref.curve}", which is no line of sketch ${ref.sketch}; only a line is an axis.`);
      if (want === "curve" && !sketchHas(sketch, ANY_CURVE, ref.curve)) {
        out.push(`${where} names "${ref.curve}", which is no line, circle, arc, ellipse, ellipse arc, spline or conic of sketch ${ref.sketch}.`);
      }
      if (want === "point" && !sketchHas(sketch, ROUND_CURVE, ref.curve)) {
        out.push(`${where} names "${ref.curve}", which is no circle, arc, ellipse or ellipse arc of sketch ${ref.sketch}; only their centres are points.`);
      }
      break;
    }
    case "sketchPoint": {
      const sketch = sketchOf(ref.sketch);
      if (sketch && isFixedReference(ref.point)) out.push(fixedReferenceText(where, ref.point, ref.sketch, "a point of the sketch itself or a corner of a body"));
      else if (sketch && !sketch.points.some((p) => p.id === ref.point)) out.push(`${where} names "${ref.point}", which is no point of sketch ${ref.sketch}.`);
      break;
    }
    case "coordinateSystem": {
      if (check.earlier.get(ref.step)?.type !== "coordinateSystem") {
        out.push(`${where} refers to "${ref.step}", which is no coordinateSystem step earlier in the timeline.`);
      }
      const part = COORDINATE_SYSTEM_PART_WANT[ref.part];
      if (part !== want) out.push(`${where} names the part ${ref.part} of a coordinate system, which is ${WANT_WORD[part]}; this field needs ${WANT_WORD[want]}.`);
      break;
    }
    case "curve3d":
      if (check.earlier.get(ref.step)?.type !== "curve3d") out.push(`${where} refers to "${ref.step}", which is no curve3d step earlier in the timeline.`);
      break;
  }
  return out;
}

/** The bodies a reference reads: the body of a face, an edge or a vertex. */
export function geomRefBodies(ref: GeomRef): string[] {
  switch (ref.kind) {
    case "bodyFace":
      return [ref.face.body];
    case "bodyEdge":
      return [ref.edge.body];
    case "bodyVertex":
      return [ref.vertex.body];
    case "originPlane":
    case "originAxis":
    case "originPoint":
    case "construction":
    case "sketchCurve":
    case "sketchPoint":
    case "coordinateSystem":
    case "curve3d":
      return [];
  }
}

/**
 * The earlier steps a reference cannot exist without: the construction step, the step that makes the body and the step the part's name
 * starts with, the sketch. Nothing for the origin. `creatorOf` names the step that makes a body (undefined: no component lists it).
 */
export function geomRefNeeds(ref: GeomRef, creatorOf: (body: string) => string | undefined): (string | undefined)[] {
  switch (ref.kind) {
    case "construction":
    case "coordinateSystem":
    case "curve3d":
      return [ref.step];
    case "bodyFace":
      return [creatorOf(ref.face.body), stepOfName(ref.face.face)];
    case "bodyEdge":
      return [creatorOf(ref.edge.body), stepOfName(ref.edge.edge)];
    case "bodyVertex":
      return [creatorOf(ref.vertex.body), stepOfName(ref.vertex.vertex)];
    case "sketchCurve":
    case "sketchPoint":
      return [ref.sketch];
    case "originPlane":
    case "originAxis":
    case "originPoint":
      return [];
  }
}
