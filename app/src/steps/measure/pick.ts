// What a click of the measure tool stands for: a picked thing of the 3D view turned into what the engine measures (a MeasureRef) plus what the
// window needs to say about it (its kind and name, the thing to mark in the view, the values only the application knows). Pure functions, no
// React, no DOM, so the rules are tested in Node.
//
// Bodies, faces, edges and corners go to the engine by their stored names (found like the single reference of a step); geometry the application
// knows in coordinates (the origin, construction geometry, coordinate systems, sketch lines and points) is handed over as points, lines,
// segments and planes. A circle or arc of a sketch has no shape of its own in the engine's vocabulary, so it is measured by its centre (a point)
// and its radius, diameter and length are worked out here from the sketch; the pair values of such a pick are those of its centre.
import type { SketchFeature } from "../../document/types.ts";
import type { MeasureRef, StepStatus, Vec3 } from "../../engine/generated/protocol.ts";
import { referenceName, type BodyView } from "../../model/index.ts";
import { isNamedBy, type PartNames } from "../../model/reference-names.ts";
import { finishedSketchData } from "../../screens/main/view-bridge.ts";
import { coordinateSystemPartOfRef, type CoordinateSystemPart } from "../../viewport/construction-pick.ts";
import { originAxisOfRef, originPointOfRef } from "../../viewport/construction.ts";
import { sketchPointWorld } from "../../viewport/sketch-point.ts";
import type { EntityRef, SketchData, SketchEntity } from "../../viewport/types.ts";

/** The kinds of pick the tool lets the view hand it: corners, sketch points, sketch lines, edges, faces, construction geometry and origin planes. */
export const MEASURE_PICK_KINDS = ["vertex", "sketchPoint", "sketch", "edge", "face", "construction", "plane"] as const;

/** One click: what the view picked, and whether the whole body was meant (Shift: a face, edge or corner then stands for its body). */
export interface MeasurePick {
  ref: EntityRef;
  whole: boolean;
  /** The stored name of the face, edge or corner, once it was resolved: its number in the body changes with the model, its name does not. */
  name?: string;
}

/** What a measured thing is, in words the window translates: the kind, and the name of the body or step it belongs to. */
export type SubjectWhat =
  | { kind: "body"; body: string }
  | { kind: "face"; body: string }
  | { kind: "edge"; body: string }
  | { kind: "vertex"; body: string }
  | { kind: "sketchLine"; sketch: string }
  | { kind: "sketchCircle"; sketch: string }
  | { kind: "sketchArc"; sketch: string }
  | { kind: "sketchPoint"; sketch: string }
  | { kind: "originPoint" }
  | { kind: "originAxis"; axis: "x" | "y" | "z" }
  | { kind: "originPlane"; plane: "xy" | "xz" | "yz" }
  | { kind: "datumPlane"; step: string }
  | { kind: "datumAxis"; step: string }
  | { kind: "datumPoint"; step: string }
  | { kind: "systemPart"; step: string; part: CoordinateSystemPart };

/** Values of a thing that only the application knows (a sketch circle or arc); mm. */
export interface OwnValues {
  radius: number;
  /** The length of the whole circle, or of the arc. */
  length: number;
  /** An arc, not a full circle. */
  arc: boolean;
}

export interface Subject {
  pick: MeasurePick;
  /** The same thing has the same key, whatever name a view gives it: two picks with one key are the identical thing. */
  key: string;
  what: SubjectWhat;
  /** What the engine measures. */
  ref: MeasureRef;
  /** The body the engine reads (a body, face, edge or corner), null for geometry in coordinates. */
  bodyId: string | null;
  /** The mesh key of that body as the window showed it when the subject was made. */
  meshKey: string | null;
  own?: OwnValues;
  /** Measured by its centre: its distances are distances of the centre. */
  centreOnly: boolean;
  /** What the view marks as picked. */
  mark: EntityRef;
}

/** Why a pick is no subject: the thing is gone from the model, or it is something the tool cannot measure. */
export type RefusalReason = "gone" | "notMeasurable" | "noLength" | "noFrame";
export type Resolved = { ok: true; subject: Subject } | { ok: false; reason: RefusalReason };

/** What resolving a pick reads of the window: the shown bodies, the step states and the finished sketches. */
export interface MeasureWorld {
  bodies: readonly Pick<BodyView, "id" | "meshKey" | "preview" | "faces" | "edges" | "vertices" | "kind">[];
  steps: readonly StepStatus[];
  sketches: readonly SketchData[];
}

/** The world of a model view and the sketch features of the document. */
export function worldOf(view: { bodies: MeasureWorld["bodies"]; steps: readonly StepStatus[] }, sketchFeatures: readonly SketchFeature[]): MeasureWorld {
  return { bodies: view.bodies.filter((b) => !b.preview), steps: view.steps, sketches: finishedSketchData(sketchFeatures, view.steps) };
}

const ORIGIN: Vec3 = { x: 0, y: 0, z: 0 };
const AXES: Record<"x" | "y" | "z", Vec3> = { x: { x: 1, y: 0, z: 0 }, y: { x: 0, y: 1, z: 0 }, z: { x: 0, y: 0, z: 1 } };
/** The normals of the origin planes (the same ones a sketch on them has: XY up, XZ towards the viewer of the front view, YZ to the right). */
const PLANE_NORMALS: Record<"xy" | "xz" | "yz", Vec3> = { xy: { x: 0, y: 0, z: 1 }, xz: { x: 0, y: -1, z: 0 }, yz: { x: 1, y: 0, z: 0 } };

const finite = (v: Vec3 | undefined): v is Vec3 => v !== undefined && Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);
const neg = (v: Vec3): Vec3 => ({ x: 0 - v.x, y: 0 - v.y, z: 0 - v.z });
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const vec3 = (v: readonly [number, number, number]): Vec3 => ({ x: v[0], y: v[1], z: v[2] });

/** The shortest segment the tool measures: a sketch line shorter than this is no line. */
const MIN_SEGMENT_MM = 1e-9;

function refused(reason: RefusalReason): Resolved {
  return { ok: false, reason };
}

function subjectOf(pick: MeasurePick, s: Omit<Subject, "pick" | "centreOnly" | "bodyId" | "meshKey" | "mark"> & Partial<Pick<Subject, "bodyId" | "meshKey" | "centreOnly" | "mark">>): Resolved {
  return { ok: true, subject: { pick, centreOnly: false, bodyId: null, meshKey: null, mark: pick.ref, ...s } };
}

/** The place of a picked part in the list of its body now: by its name once that is known, before by the number the view gave. -1: it is not there. */
const placeOf = (parts: readonly PartNames[] | undefined, id: number, name: string | undefined): number => (name === undefined ? (parts?.[id] ? id : -1) : (parts?.findIndex((p) => isNamedBy(p, name)) ?? -1));

function wholeBody(pick: MeasurePick, bodyId: string, world: MeasureWorld): Resolved {
  const body = world.bodies.find((b) => b.id === bodyId);
  if (!body) return refused("gone");
  return subjectOf({ ...pick, whole: true }, { key: `body:${bodyId}`, what: { kind: "body", body: bodyId }, ref: { kind: "body", body: bodyId }, bodyId, meshKey: body.meshKey, mark: { kind: "body", bodyId } });
}

function ofSketchEntity(pick: MeasurePick, sketch: SketchData, entity: SketchEntity): Resolved {
  const g = entity.geometry;
  const frame = sketch.plane;
  const world = (p: readonly [number, number]): Vec3 => vec3(sketchPointWorld({ plane: frame }, p));
  const key = `sketch:${sketch.id}:${entity.id}`;
  if (g.type === "line") {
    const start = world(g.a);
    const end = world(g.b);
    if (dist(start, end) < MIN_SEGMENT_MM) return refused("noLength");
    return subjectOf(pick, { key, what: { kind: "sketchLine", sketch: sketch.id }, ref: { kind: "segment", start, end } });
  }
  if (g.type === "circle") {
    return subjectOf(pick, {
      key,
      what: { kind: "sketchCircle", sketch: sketch.id },
      ref: { kind: "point", point: world(g.center) },
      own: { radius: g.radius, length: 2 * Math.PI * g.radius, arc: false },
      centreOnly: true,
    });
  }
  if (g.type === "arc") {
    const sweep = g.end - g.start;
    return subjectOf(pick, {
      key,
      what: { kind: "sketchArc", sketch: sketch.id },
      ref: { kind: "point", point: world(g.center) },
      own: { radius: g.radius, length: Math.abs(sweep) * g.radius, arc: true },
      centreOnly: true,
    });
  }
  // Ellipses, splines, conics and text outlines are polylines to the view: they have no exact shape to measure here.
  return refused("notMeasurable");
}

function ofDatum(pick: MeasurePick, stepId: string, world: MeasureWorld): Resolved {
  const state = world.steps.find((s) => s.featureId === stepId);
  const datum = state?.datum;
  if (!datum || (state.state !== "ok" && state.state !== "warning") || !finite(datum.origin)) return refused("gone");
  if (datum.kind === "point") return subjectOf(pick, { key: `datum:${stepId}`, what: { kind: "datumPoint", step: stepId }, ref: { kind: "point", point: datum.origin } });
  if (!finite(datum.direction)) return refused("gone");
  if (datum.kind === "axis") return subjectOf(pick, { key: `datum:${stepId}`, what: { kind: "datumAxis", step: stepId }, ref: { kind: "line", point: datum.origin, direction: datum.direction } });
  return subjectOf(pick, { key: `datum:${stepId}`, what: { kind: "datumPlane", step: stepId }, ref: { kind: "plane", plane: { point: datum.origin, normal: datum.direction } } });
}

function ofSystemPart(pick: MeasurePick, step: string, part: CoordinateSystemPart, world: MeasureWorld): Resolved {
  const state = world.steps.find((s) => s.featureId === step);
  const frame = state?.frame;
  if (!frame || (state.state !== "ok" && state.state !== "warning") || ![frame.origin, frame.u, frame.v, frame.normal].every(finite)) return refused("gone");
  const key = `system:${step}:${part}`;
  const what: SubjectWhat = { kind: "systemPart", step, part };
  switch (part) {
    case "origin":
      return subjectOf(pick, { key, what, ref: { kind: "point", point: frame.origin } });
    case "x":
      return subjectOf(pick, { key, what, ref: { kind: "line", point: frame.origin, direction: frame.u } });
    case "y":
      return subjectOf(pick, { key, what, ref: { kind: "line", point: frame.origin, direction: frame.v } });
    case "z":
      return subjectOf(pick, { key, what, ref: { kind: "line", point: frame.origin, direction: frame.normal } });
    case "xy":
      return subjectOf(pick, { key, what, ref: { kind: "plane", plane: { point: frame.origin, normal: frame.normal } } });
    case "xz":
      return subjectOf(pick, { key, what, ref: { kind: "plane", plane: { point: frame.origin, normal: neg(frame.v) } } });
    case "yz":
      return subjectOf(pick, { key, what, ref: { kind: "plane", plane: { point: frame.origin, normal: frame.u } } });
  }
}

/**
 * What a pick stands for in the shown model, or why it stands for nothing (it is gone: the body, step or sketch is not in the model any more; or it
 * cannot be measured). Called again for every pick when the model changes, so a result never refers to something that moved or vanished.
 */
export function resolvePick(pick: MeasurePick, world: MeasureWorld): Resolved {
  const ref = pick.ref;
  switch (ref.kind) {
    case "body":
      return wholeBody(pick, ref.bodyId, world);
    case "face":
    case "edge":
    case "vertex": {
      const body = world.bodies.find((b) => b.id === ref.bodyId);
      if (!body) return refused("gone");
      // Shift, or a body made of the triangles of a mesh file (one face, no edges, no corners): the whole body.
      if (pick.whole || body.kind === "mesh") return wholeBody(pick, ref.bodyId, world);
      const base = { bodyId: body.id, meshKey: body.meshKey };
      if (ref.kind === "face") {
        const faceId = placeOf(body.faces, ref.faceId, pick.name);
        if (faceId < 0) return refused("gone");
        const name = referenceName(body.faces[faceId]!);
        return subjectOf({ ...pick, ref: { ...ref, faceId }, name }, { ...base, key: `face:${body.id}:${name}`, what: { kind: "face", body: body.id }, ref: { kind: "bodyFace", face: { body: body.id, face: name } } });
      }
      if (ref.kind === "edge") {
        const edgeId = placeOf(body.edges, ref.edgeId, pick.name);
        if (edgeId < 0) return refused("gone");
        const name = referenceName(body.edges[edgeId]!);
        return subjectOf({ ...pick, ref: { ...ref, edgeId }, name }, { ...base, key: `edge:${body.id}:${name}`, what: { kind: "edge", body: body.id }, ref: { kind: "bodyEdge", edge: { body: body.id, edge: name } } });
      }
      const vertexId = placeOf(body.vertices, ref.vertexId, pick.name);
      if (vertexId < 0) return refused("gone");
      const name = referenceName(body.vertices![vertexId]!);
      return subjectOf({ ...pick, ref: { ...ref, vertexId }, name }, { ...base, key: `vertex:${body.id}:${name}`, what: { kind: "vertex", body: body.id }, ref: { kind: "bodyVertex", vertex: { body: body.id, vertex: name } } });
    }
    case "plane":
      return subjectOf(pick, {
        key: `origin-plane:${ref.plane}`,
        what: { kind: "originPlane", plane: ref.plane },
        ref: { kind: "plane", plane: { point: ORIGIN, normal: PLANE_NORMALS[ref.plane] } },
      });
    case "construction": {
      const axis = originAxisOfRef(ref);
      if (axis) return subjectOf(pick, { key: `origin-axis:${axis.axis}`, what: { kind: "originAxis", axis: axis.axis }, ref: { kind: "line", point: ORIGIN, direction: AXES[axis.axis] } });
      if (originPointOfRef(ref)) return subjectOf(pick, { key: "origin-point", what: { kind: "originPoint" }, ref: { kind: "point", point: ORIGIN } });
      const part = coordinateSystemPartOfRef(ref);
      if (part) return ofSystemPart(pick, part.step, part.part, world);
      return ofDatum(pick, ref.stepId, world);
    }
    case "sketch": {
      const sketch = world.sketches.find((s) => s.id === ref.sketchId);
      if (!sketch) return refused("gone");
      const entity = sketch.entities.find((e) => e.id === ref.entityId);
      return entity ? ofSketchEntity(pick, sketch, entity) : refused("gone");
    }
    case "sketchPoint": {
      const sketch = world.sketches.find((s) => s.id === ref.sketchId);
      const found = sketch?.points?.find((p) => p.id === ref.pointId);
      if (!sketch || !found) return refused("gone");
      const point = vec3(sketchPointWorld({ plane: sketch.plane }, found.at));
      return subjectOf(pick, { key: `sketch-point:${sketch.id}:${found.id}`, what: { kind: "sketchPoint", sketch: sketch.id }, ref: { kind: "point", point } });
    }
    case "component":
    case "profile":
      return refused("notMeasurable");
  }
}

/**
 * What a measurement is asked for and answered on: the engine's refs and the body each reads with its mesh key. A change of it means the shown
 * answer (if any) is no longer the one for what the window shows now.
 */
export function inputKeyOf(subjects: readonly Subject[]): string {
  return subjects.map((s) => `${JSON.stringify(s.ref)}@${s.bodyId ?? ""}:${s.meshKey ?? ""}`).join("|");
}
