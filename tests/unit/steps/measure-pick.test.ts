// What a click of the measure tool stands for (steps/measure/pick.ts): the stored name of a face, edge or corner, the whole body (Shift, or a mesh
// body), the origin, construction geometry and the parts of a coordinate system as points, lines and planes in coordinates, sketch lines as segments
// and sketch circles and arcs by their centre with their own values, and what is refused (gone, not measurable). The engine measures nothing here.
import { describe, expect, it } from "vitest";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { inputKeyOf, resolvePick, worldOf, type MeasurePick, type MeasureWorld, type Subject } from "../../../app/src/steps/measure/pick.ts";
import type { EntityRef, SketchData } from "../../../app/src/viewport/types.ts";

const part = (name: string, refName?: string) => ({ name, ...(refName ? { refName } : {}) });
const body = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  meshKey: `key-${id}`,
  preview: false,
  faces: [{ ...part("f2:end", "end"), surface: "plane" as const, triangleStart: 0, triangleCount: 2 }, { ...part("f2:side:l1"), surface: "plane" as const, triangleStart: 2, triangleCount: 2 }],
  edges: [{ ...part("f2:end:l1", "end:l1"), pointStart: 0, pointCount: 2 }, { ...part("f2:lateral:p1"), pointStart: 2, pointCount: 2 }],
  vertices: [{ ...part("f2:end:p1", "p1"), point: { x: 0, y: 0, z: 10 } }, { ...part("f2:end:p2"), point: { x: 30, y: 0, z: 10 } }],
  ...over,
});

const sketch: SketchData = {
  id: "s1",
  plane: { origin: [0, 0, 10], xAxis: [1, 0, 0], yAxis: [0, 1, 0] },
  entities: [
    { id: 1, kind: "bodyEdge", geometry: { type: "line", a: [0, 0], b: [30, 40] } },
    { id: 2, kind: "bodyEdge", geometry: { type: "circle", center: [5, 5], radius: 3 } },
    { id: 3, kind: "bodyEdge", geometry: { type: "arc", center: [0, 0], radius: 10, start: 0, end: Math.PI / 2 } },
    { id: 4, kind: "bodyEdge", geometry: { type: "polyline", points: [[0, 0], [1, 1], [2, 0]] } },
    { id: 5, kind: "bodyEdge", geometry: { type: "line", a: [7, 7], b: [7, 7] } },
  ],
  points: [{ id: "p1", at: [2, 3] }],
};

const steps: StepStatus[] = [
  { featureId: "c1", state: "ok", cached: false, ms: 0, datum: { kind: "plane", origin: { x: 0, y: 0, z: 5 }, direction: { x: 0, y: 0, z: 1 } } },
  { featureId: "c2", state: "ok", cached: false, ms: 0, datum: { kind: "axis", origin: { x: 1, y: 2, z: 3 }, direction: { x: 1, y: 0, z: 0 } } },
  { featureId: "c3", state: "ok", cached: false, ms: 0, datum: { kind: "point", origin: { x: 4, y: 5, z: 6 } } },
  { featureId: "c4", state: "error", cached: false, ms: 0 },
  { featureId: "cs1", state: "ok", cached: false, ms: 0, frame: { origin: { x: 10, y: 20, z: 30 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } } },
];

const world: MeasureWorld = { bodies: [body("b1"), body("m1", { kind: "mesh" })], steps, sketches: [sketch] };

function subjectOf(ref: EntityRef, whole = false, w: MeasureWorld = world): Subject {
  const r = resolvePick({ ref, whole }, w);
  if (!r.ok) throw new Error(`refused: ${r.reason}`);
  return r.subject;
}
const refusal = (ref: EntityRef, w: MeasureWorld = world) => {
  const r = resolvePick({ ref, whole: false }, w);
  return r.ok ? null : r.reason;
};

describe("a pick of a body face, edge or corner", () => {
  it("goes to the engine by the stored name of the part: the short reference name where there is one, else its own name", () => {
    const face = subjectOf({ kind: "face", bodyId: "b1", faceId: 0 });
    expect(face.ref).toEqual({ kind: "bodyFace", face: { body: "b1", face: "end" } });
    expect(face.what).toEqual({ kind: "face", body: "b1" });
    expect(face.bodyId).toBe("b1");
    expect(face.meshKey).toBe("key-b1");
    expect(face.mark).toEqual({ kind: "face", bodyId: "b1", faceId: 0 });
    expect(subjectOf({ kind: "face", bodyId: "b1", faceId: 1 }).ref).toEqual({ kind: "bodyFace", face: { body: "b1", face: "f2:side:l1" } });
    expect(subjectOf({ kind: "edge", bodyId: "b1", edgeId: 0 }).ref).toEqual({ kind: "bodyEdge", edge: { body: "b1", edge: "end:l1" } });
    expect(subjectOf({ kind: "edge", bodyId: "b1", edgeId: 1 }).ref).toEqual({ kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } });
    expect(subjectOf({ kind: "vertex", bodyId: "b1", vertexId: 0 }).ref).toEqual({ kind: "bodyVertex", vertex: { body: "b1", vertex: "p1" } });
    expect(subjectOf({ kind: "vertex", bodyId: "b1", vertexId: 1 }).ref).toEqual({ kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p2" } });
  });

  it("is the whole body with Shift, marked as the body", () => {
    for (const ref of [{ kind: "face", bodyId: "b1", faceId: 0 }, { kind: "edge", bodyId: "b1", edgeId: 1 }, { kind: "vertex", bodyId: "b1", vertexId: 1 }] as EntityRef[]) {
      const s = subjectOf(ref, true);
      expect(s.ref).toEqual({ kind: "body", body: "b1" });
      expect(s.what).toEqual({ kind: "body", body: "b1" });
      expect(s.mark).toEqual({ kind: "body", bodyId: "b1" });
      expect(s.key).toBe("body:b1");
      expect(s.pick.whole).toBe(true);
    }
  });

  it("is the whole body for a mesh body (it has one face and no edges or corners to name)", () => {
    expect(subjectOf({ kind: "face", bodyId: "m1", faceId: 0 }).ref).toEqual({ kind: "body", body: "m1" });
  });

  it("gives the same key to the same thing however it was picked, and another key to another", () => {
    const a = subjectOf({ kind: "face", bodyId: "b1", faceId: 0 });
    expect(subjectOf({ kind: "face", bodyId: "b1", faceId: 0 }, false).key).toBe(a.key);
    expect(subjectOf({ kind: "face", bodyId: "b1", faceId: 1 }).key).not.toBe(a.key);
    expect(subjectOf({ kind: "body", bodyId: "b1" }).key).toBe(subjectOf({ kind: "face", bodyId: "b1", faceId: 1 }, true).key);
  });

  it("is refused as gone when the body or the part is not in the shown model", () => {
    expect(refusal({ kind: "face", bodyId: "nobody", faceId: 0 })).toBe("gone");
    expect(refusal({ kind: "face", bodyId: "b1", faceId: 9 })).toBe("gone");
    expect(refusal({ kind: "edge", bodyId: "b1", edgeId: 9 })).toBe("gone");
    expect(refusal({ kind: "vertex", bodyId: "b1", vertexId: 9 })).toBe("gone");
    expect(refusal({ kind: "body", bodyId: "nobody" })).toBe("gone");
  });

  it("leaves out the bodies of a command's preview", () => {
    const shown = worldOf({ bodies: [body("b1"), body("b2", { preview: true })], steps }, []);
    expect(shown.bodies.map((b) => b.id)).toEqual(["b1"]);
    expect(refusal({ kind: "face", bodyId: "b2", faceId: 0 }, shown)).toBe("gone");
  });
});

describe("a pick of the origin and of construction geometry", () => {
  it("measures the origin planes, axes and the origin point in coordinates", () => {
    expect(subjectOf({ kind: "plane", plane: "xy" }).ref).toEqual({ kind: "plane", plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 1 } } });
    expect(subjectOf({ kind: "plane", plane: "xz" }).ref).toEqual({ kind: "plane", plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: -1, z: 0 } } });
    expect(subjectOf({ kind: "plane", plane: "yz" }).ref).toEqual({ kind: "plane", plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 1, y: 0, z: 0 } } });
    expect(subjectOf({ kind: "construction", stepId: "origin:y" }).ref).toEqual({ kind: "line", point: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 1, z: 0 } });
    expect(subjectOf({ kind: "construction", stepId: "origin:point" }).ref).toEqual({ kind: "point", point: { x: 0, y: 0, z: 0 } });
    expect(subjectOf({ kind: "construction", stepId: "origin:z" }).what).toEqual({ kind: "originAxis", axis: "z" });
    expect(subjectOf({ kind: "plane", plane: "xz" }).bodyId).toBeNull();
  });

  it("reads a construction plane, axis and point from the datum the engine reported for its step", () => {
    expect(subjectOf({ kind: "construction", stepId: "c1" }).ref).toEqual({ kind: "plane", plane: { point: { x: 0, y: 0, z: 5 }, normal: { x: 0, y: 0, z: 1 } } });
    expect(subjectOf({ kind: "construction", stepId: "c2" }).ref).toEqual({ kind: "line", point: { x: 1, y: 2, z: 3 }, direction: { x: 1, y: 0, z: 0 } });
    expect(subjectOf({ kind: "construction", stepId: "c3" }).ref).toEqual({ kind: "point", point: { x: 4, y: 5, z: 6 } });
    expect(subjectOf({ kind: "construction", stepId: "c3" }).what).toEqual({ kind: "datumPoint", step: "c3" });
  });

  it("refuses a construction step that failed or is not in the model", () => {
    expect(refusal({ kind: "construction", stepId: "c4" })).toBe("gone");
    expect(refusal({ kind: "construction", stepId: "nope" })).toBe("gone");
  });

  it("measures the parts of a coordinate system: its planes, axes and origin", () => {
    const origin = { x: 10, y: 20, z: 30 };
    expect(subjectOf({ kind: "construction", stepId: "cs1:origin" }).ref).toEqual({ kind: "point", point: origin });
    expect(subjectOf({ kind: "construction", stepId: "cs1:x" }).ref).toEqual({ kind: "line", point: origin, direction: { x: 1, y: 0, z: 0 } });
    expect(subjectOf({ kind: "construction", stepId: "cs1:z" }).ref).toEqual({ kind: "line", point: origin, direction: { x: 0, y: 0, z: 1 } });
    expect(subjectOf({ kind: "construction", stepId: "cs1:xy" }).ref).toEqual({ kind: "plane", plane: { point: origin, normal: { x: 0, y: 0, z: 1 } } });
    // The XZ plane has the sense of the origin's XZ plane: its normal is minus the second axis.
    expect(subjectOf({ kind: "construction", stepId: "cs1:xz" }).ref).toEqual({ kind: "plane", plane: { point: origin, normal: { x: 0, y: -1, z: 0 } } });
    expect(subjectOf({ kind: "construction", stepId: "cs1:yz" }).ref).toEqual({ kind: "plane", plane: { point: origin, normal: { x: 1, y: 0, z: 0 } } });
    expect(subjectOf({ kind: "construction", stepId: "cs1:yz" }).what).toEqual({ kind: "systemPart", step: "cs1", part: "yz" });
    expect(refusal({ kind: "construction", stepId: "csX:yz" })).toBe("gone");
  });
});

describe("a pick of a sketch", () => {
  it("measures a line as a segment in the world, on the plane of its sketch", () => {
    const s = subjectOf({ kind: "sketch", sketchId: "s1", entityId: 1 });
    expect(s.ref).toEqual({ kind: "segment", start: { x: 0, y: 0, z: 10 }, end: { x: 30, y: 40, z: 10 } });
    expect(s.what).toEqual({ kind: "sketchLine", sketch: "s1" });
    expect(s.centreOnly).toBe(false);
  });

  it("measures a circle by its centre and brings its radius and length with it", () => {
    const s = subjectOf({ kind: "sketch", sketchId: "s1", entityId: 2 });
    expect(s.ref).toEqual({ kind: "point", point: { x: 5, y: 5, z: 10 } });
    expect(s.centreOnly).toBe(true);
    expect(s.own?.radius).toBe(3);
    expect(s.own?.length).toBeCloseTo(2 * Math.PI * 3, 12);
    expect(s.own?.arc).toBe(false);
  });

  it("measures an arc by its centre, with the length of the arc", () => {
    const s = subjectOf({ kind: "sketch", sketchId: "s1", entityId: 3 });
    expect(s.ref).toEqual({ kind: "point", point: { x: 0, y: 0, z: 10 } });
    expect(s.own?.length).toBeCloseTo((Math.PI / 2) * 10, 12);
    expect(s.own?.arc).toBe(true);
  });

  it("measures a point of the sketch as a point in the world", () => {
    const s = subjectOf({ kind: "sketchPoint", sketchId: "s1", pointId: "p1" });
    expect(s.ref).toEqual({ kind: "point", point: { x: 2, y: 3, z: 10 } });
  });

  it("refuses what has no exact shape or no length, and what is not there", () => {
    expect(refusal({ kind: "sketch", sketchId: "s1", entityId: 4 })).toBe("notMeasurable");
    expect(refusal({ kind: "sketch", sketchId: "s1", entityId: 5 })).toBe("noLength");
    expect(refusal({ kind: "sketch", sketchId: "s1", entityId: 99 })).toBe("gone");
    expect(refusal({ kind: "sketch", sketchId: "s9", entityId: 1 })).toBe("gone");
    expect(refusal({ kind: "sketchPoint", sketchId: "s1", pointId: "p9" })).toBe("gone");
    expect(refusal({ kind: "profile", sketchId: "s1", regionId: "r1" })).toBe("notMeasurable");
    expect(refusal({ kind: "component", componentId: "root" })).toBe("notMeasurable");
  });
});

describe("the input key of a measurement", () => {
  const pick = (ref: EntityRef): MeasurePick => ({ ref, whole: false });

  it("changes when a body the measurement reads was rebuilt, and when geometry in coordinates moved, and only then", () => {
    const face = subjectOf({ kind: "face", bodyId: "b1", faceId: 0 });
    const same = subjectOf({ kind: "face", bodyId: "b1", faceId: 0 });
    expect(inputKeyOf([face])).toBe(inputKeyOf([same]));
    const rebuilt = subjectOf({ kind: "face", bodyId: "b1", faceId: 0 }, false, { ...world, bodies: [body("b1", { meshKey: "other"})] });
    expect(inputKeyOf([rebuilt])).not.toBe(inputKeyOf([face]));
    const moved = { ...sketch, plane: { ...sketch.plane, origin: [0, 0, 11] as [number, number, number] } };
    const a = subjectOf({ kind: "sketch", sketchId: "s1", entityId: 1 });
    const b = subjectOf({ kind: "sketch", sketchId: "s1", entityId: 1 }, false, { ...world, sketches: [moved] });
    expect(inputKeyOf([a])).not.toBe(inputKeyOf([b]));
    expect(inputKeyOf([face, a])).not.toBe(inputKeyOf([a, face]));
    expect(resolvePick(pick({ kind: "plane", plane: "xy" }), world).ok).toBe(true);
  });
});
