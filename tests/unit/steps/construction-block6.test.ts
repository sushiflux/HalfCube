// The app side of the eleven extended ways of making a construction plane, axis or point as data (slots,
// numbers, definitions both ways), what a pick of the view is for them, the switch that keeps a way out of the toolbar until its engine side is
// built, and the command with a path (chain of curves), a position along it and a crossing number.
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand, parseWhich, valueText } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, messageReserve, methodTitle, positionProblem } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { DATUM_GLYPH } from "../../../app/src/steps/construction-common/glyphs.ts";
import {
  AXIS_METHODS,
  axisDefinition,
  BLOCK6_AXIS_METHODS,
  BLOCK6_PLANE_METHODS,
  BLOCK6_POINT_METHODS,
  entitiesOf,
  formOfAxis,
  formOfPlane,
  formOfPoint,
  hasPath,
  hasWhich,
  isBlock6Method,
  needsBody,
  PLANE_METHODS,
  planeDefinition,
  POINT_METHODS,
  pointDefinition,
  slotChosen,
  slotForPick,
  slotsOf,
  START_ANGLE,
  START_EXTRAS,
  typeOfMethod,
  valueOf,
  type DatumMethod,
} from "../../../app/src/steps/construction-common/methods.ts";
import { datumPick } from "../../../app/src/steps/construction-common/pick.ts";
import { isMethodReady } from "../../../app/src/steps/construction-common/ready.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: tEn } = makeState("en");

const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const xAxis: GeomRef = { kind: "originAxis", axis: "x" };
const origin: GeomRef = { kind: "originPoint" };
const top: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
const side: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p1" } };
const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } };
const curve = (id: string): GeomRef => ({ kind: "sketchCurve", sketch: "f1", curve: id });

const BLOCK6: readonly DatumMethod[] = [...BLOCK6_PLANE_METHODS, ...BLOCK6_AXIS_METHODS, ...BLOCK6_POINT_METHODS];

describe("the ways of Block 6 as data", () => {
  it("name every new method once, apart from the ways of package 4n, and know which step each makes", () => {
    expect([...BLOCK6_PLANE_METHODS]).toEqual(["tangent", "tangentAngle", "normalToCurve", "twoLines", "planeAlongPath"]);
    expect([...BLOCK6_AXIS_METHODS]).toEqual(["normalToFace", "twoPlanes"]);
    expect([...BLOCK6_POINT_METHODS]).toEqual(["at", "twoCurves", "threePlanes", "curvePlane", "pointAlongPath"]);
    expect(new Set([...PLANE_METHODS, ...AXIS_METHODS, ...POINT_METHODS]).size).toBe(PLANE_METHODS.length + AXIS_METHODS.length + POINT_METHODS.length);
    expect(BLOCK6.every(isBlock6Method)).toBe(true);
    expect(["offset", "angle", "midplane", "threePoints", "faceAxis", "edge", "twoPoints", "vertex"].some((m) => isBlock6Method(m as DatumMethod))).toBe(false);
    for (const m of BLOCK6_PLANE_METHODS) expect(typeOfMethod(m)).toBe("constructionPlane");
    for (const m of BLOCK6_AXIS_METHODS) expect(typeOfMethod(m)).toBe("constructionAxis");
    for (const m of BLOCK6_POINT_METHODS) expect(typeOfMethod(m)).toBe("constructionPoint");
  });

  it("have a symbol, a title and a hint in German and in English, none of them a missing key", () => {
    const { t: en } = makeState("en");
    for (const method of BLOCK6) {
      expect([method, DATUM_GLYPH[method]]).toEqual([method, expect.any(String)]);
      for (const [lang, translate] of [["de", t], ["en", en]] as const) {
        const title = methodTitle(translate, method);
        expect([method, lang, title.includes("steps.") || title.trim() === ""]).toEqual([method, lang, false]);
        // The room under the fields lists the hint first: it reads in both languages too.
        const reserve = messageReserve(translate, method, lang === "de");
        expect([method, lang, reserve.some((text) => text.includes("steps."))]).toEqual([method, lang, false]);
      }
      expect(methodTitle(t, method)).not.toBe(methodTitle(en, method));
    }
  });

  it("need what the plan says: the slots of each way, in the order of the dialog", () => {
    const keys = (m: DatumMethod) => slotsOf(m).map((s) => s.key);
    expect(keys("tangent")).toEqual(["face", "point"]);
    expect(keys("tangentAngle")).toEqual(["face", "plane"]);
    expect(keys("normalToCurve")).toEqual(["curve", "point"]);
    expect(keys("twoLines")).toEqual(["line1", "line2"]);
    expect(keys("planeAlongPath")).toEqual(["path"]);
    expect(keys("normalToFace")).toEqual(["face", "point"]);
    expect(keys("twoPlanes")).toEqual(["plane1", "plane2"]);
    expect(keys("at")).toEqual(["point"]);
    expect(keys("twoCurves")).toEqual(["curve1", "curve2"]);
    expect(keys("threePlanes")).toEqual(["plane1", "plane2", "plane3"]);
    expect(keys("curvePlane")).toEqual(["curve", "plane"]);
    expect(keys("pointAlongPath")).toEqual(["path"]);
    // The path takes a list: it is chosen when it has one link at least.
    expect(slotsOf("planeAlongPath")[0]).toMatchObject({ list: true, want: "curve" });
    expect(slotChosen({}, { key: "path" })).toBe(false);
    expect(slotChosen({ path: [] }, { key: "path" })).toBe(false);
    expect(slotChosen({ path: [curve("l1")] }, { key: "path" })).toBe(true);
  });

  it("offer the view what the field takes: curves are sketch curves and edges, the centre also circles and spheres, the path the chain tool's kinds", () => {
    expect(entitiesOf("planeAlongPath")).toEqual(["sketch", "edge"]);
    expect(entitiesOf("pointAlongPath")).toEqual(["sketch", "edge"]);
    expect(entitiesOf("twoCurves")).toEqual(["sketch", "edge"]);
    expect(entitiesOf("tangent")).toEqual(expect.arrayContaining(["face", "vertex", "construction"]));
    expect(entitiesOf("at")).toEqual(expect.arrayContaining(["vertex", "construction", "sketchPoint", "edge", "sketch", "face"]));
    expect(entitiesOf("twoPlanes")).toEqual(entitiesOf("midplane"));
  });

  it("give the numbers: an angle of 90° for the tangent angle, the path's share 0.5 or a distance of 10 mm, nothing for the rest", () => {
    expect(valueOf("tangentAngle")?.start).toEqual(START_ANGLE);
    expect(valueOf("planeAlongPath")).toMatchObject({ kind: "scalar", field: "fraction", path: "position/fraction", start: { value: 0.5 } });
    expect(valueOf("pointAlongPath", "distance")).toMatchObject({ kind: "length", field: "distance", path: "position/distance", start: { value: 10, unit: "mm" } });
    expect(valueOf("offset")).toMatchObject({ path: "distance" });
    expect(valueOf("angle")).toMatchObject({ path: "angle" });
    for (const m of BLOCK6.filter((m) => m !== "tangentAngle" && !hasPath(m))) expect([m, valueOf(m)]).toEqual([m, null]);
    expect(BLOCK6.filter(hasPath)).toEqual(["planeAlongPath", "pointAlongPath"]);
    expect(BLOCK6.filter(hasWhich)).toEqual(["twoCurves", "curvePlane"]);
  });

  it("need a body only where every thing to choose comes from one", () => {
    expect(BLOCK6.filter(needsBody)).toEqual(["tangent", "tangentAngle", "normalToFace"]);
  });
});

describe("a definition and the dialog's form, both ways", () => {
  it("round-trips every plane of Block 6", () => {
    const roundPlane = (method: (typeof BLOCK6_PLANE_METHODS)[number], refs: Parameters<typeof planeDefinition>[1], value: Parameters<typeof planeDefinition>[2], extras = START_EXTRAS) => {
      const definition = planeDefinition(method, refs, value, extras)!;
      expect(definition).not.toBeNull();
      const form = formOfPlane(definition)!;
      expect(form.method).toBe(method);
      expect(planeDefinition(form.method as (typeof BLOCK6_PLANE_METHODS)[number], form.refs, form.value, { ...START_EXTRAS, ...form.extras })).toEqual(definition);
      return definition;
    };
    expect(roundPlane("tangent", { face: side, point: corner }, null)).toEqual({ kind: "tangent", face: { body: "b1", face: "f4:side:c1" }, point: corner });
    expect(roundPlane("tangentAngle", { face: side, plane: xy }, { value: 30, unit: "deg" })).toEqual({ kind: "tangentAngle", face: { body: "b1", face: "f4:side:c1" }, plane: xy, angle: { value: 30, unit: "deg" } });
    expect(roundPlane("normalToCurve", { curve: edge, point: origin }, null)).toEqual({ kind: "normalToCurve", curve: edge, point: origin });
    expect(roundPlane("twoLines", { line1: xAxis, line2: curve("l1") }, null)).toEqual({ kind: "twoLines", line1: xAxis, line2: curve("l1") });
    expect(roundPlane("planeAlongPath", { path: [curve("l1"), curve("l2")] }, { value: 0.25 })).toEqual({ kind: "alongPath", path: [curve("l1"), curve("l2")], position: { mode: "fraction", fraction: { value: 0.25 } } });
    expect(roundPlane("planeAlongPath", { path: [edge] }, { value: 7.5, unit: "mm" }, { position: "distance", flip: true, which: 0 })).toEqual({
      kind: "alongPath",
      path: [edge],
      position: { mode: "distance", distance: { value: 7.5, unit: "mm" } },
      flip: true,
    });
  });

  it("round-trips the axes and the points of Block 6, a crossing written only when it is not the first", () => {
    const normal = axisDefinition("normalToFace", { face: top, point: corner })!;
    expect(normal).toEqual({ kind: "normalToFace", face: { body: "b1", face: "f2:end" }, point: corner });
    expect(formOfAxis(normal)).toEqual({ method: "normalToFace", refs: { face: top, point: corner }, value: null });
    const planes = axisDefinition("twoPlanes", { plane1: xy, plane2: top })!;
    expect(formOfAxis(planes)).toEqual({ method: "twoPlanes", refs: { plane1: xy, plane2: top }, value: null });

    expect(formOfPoint(pointDefinition("at", { point: side })!)).toEqual({ method: "at", refs: { point: side }, value: null });
    expect(pointDefinition("twoCurves", { curve1: edge, curve2: curve("l1") })).toEqual({ kind: "twoCurves", curve1: edge, curve2: curve("l1") });
    const second = pointDefinition("twoCurves", { curve1: edge, curve2: curve("l1") }, null, { ...START_EXTRAS, which: 1 })!;
    expect(second).toMatchObject({ which: 1 });
    expect(formOfPoint(second)).toEqual({ method: "twoCurves", refs: { curve1: edge, curve2: curve("l1") }, value: null, extras: { which: 1 } });
    expect(formOfPoint(pointDefinition("twoCurves", { curve1: edge, curve2: curve("l1") })!)?.extras).toEqual({ which: 0 });
    const three = pointDefinition("threePlanes", { plane1: xy, plane2: top, plane3: { kind: "originPlane", plane: "yz" } })!;
    expect(three).toMatchObject({ kind: "threePlanes", planes: [xy, top, { kind: "originPlane", plane: "yz" }] });
    expect(formOfPoint(three)?.refs).toEqual({ plane1: xy, plane2: top, plane3: { kind: "originPlane", plane: "yz" } });
    expect(formOfPoint({ kind: "threePlanes", planes: [xy, top] })).toBeNull();
    const cp = pointDefinition("curvePlane", { curve: edge, plane: xy }, null, { ...START_EXTRAS, which: 2 })!;
    expect(cp).toEqual({ kind: "curvePlane", curve: edge, plane: xy, which: 2 });
    expect(formOfPoint(cp)).toMatchObject({ method: "curvePlane", extras: { which: 2 } });
    const along = pointDefinition("pointAlongPath", { path: [edge] }, { value: 1 })!;
    expect(formOfPoint(along)).toEqual({ method: "pointAlongPath", refs: { path: [edge] }, value: { value: 1 }, extras: { position: "fraction", flip: false } });
  });

  it("build nothing while a reference or the number is missing, or of the wrong kind", () => {
    expect(planeDefinition("tangent", { face: side }, null)).toBeNull();
    expect(planeDefinition("tangent", { face: xy, point: corner }, null)).toBeNull();
    expect(planeDefinition("tangentAngle", { face: side, plane: xy }, null)).toBeNull();
    expect(planeDefinition("tangentAngle", { face: side, plane: xy }, { value: 0.5 })).toBeNull();
    expect(planeDefinition("planeAlongPath", { path: [] }, { value: 0.5 })).toBeNull();
    // A path link must be a sketch curve or an edge; a fraction needs a plain number, a distance a length.
    expect(planeDefinition("planeAlongPath", { path: [top] }, { value: 0.5 })).toBeNull();
    expect(planeDefinition("planeAlongPath", { path: [edge] }, { value: 10, unit: "mm" })).toBeNull();
    expect(planeDefinition("planeAlongPath", { path: [edge] }, { value: 0.5 }, { ...START_EXTRAS, position: "distance" })).toBeNull();
    expect(axisDefinition("normalToFace", { face: xy, point: corner })).toBeNull();
    expect(pointDefinition("at", {})).toBeNull();
    expect(pointDefinition("threePlanes", { plane1: xy, plane2: top })).toBeNull();
  });
});

describe("where a pick goes", () => {
  const sphereFaceRoles = { asFace: { geom: side, surface: "sphere" }, asPoint: side };

  it("fills the face first, then the point, for a tangent plane and an axis normal to a face", () => {
    for (const method of ["tangent", "normalToFace"] as const) {
      expect(slotForPick(method, {}, { asFace: { geom: top, surface: "plane" }, asPlane: top })).toEqual({ key: "face", geom: top });
      expect(slotForPick(method, {}, { asPoint: corner })).toEqual({ key: "point", geom: corner });
      // Both chosen: another face replaces the face, another point the point; a sphere with a face chosen is the point (its centre).
      expect(slotForPick(method, { face: top, point: corner }, { asFace: { geom: side, surface: "cylinder" } })).toEqual({ key: "face", geom: side });
      expect(slotForPick(method, { face: top }, sphereFaceRoles)).toEqual({ key: "point", geom: side });
      expect(slotForPick(method, {}, sphereFaceRoles)).toEqual({ key: "face", geom: side });
      expect(slotForPick(method, {}, { asPlane: xy })).toBeNull();
    }
  });

  it("takes only a cylinder or a cone as the face of the angle form, and a plane as its reference", () => {
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: side, surface: "cylinder" } })).toEqual({ key: "face", geom: side });
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: side, surface: "cone" } })?.key).toBe("face");
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: side, surface: "sphere" }, asPoint: side })).toBeNull();
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: top, surface: "plane" }, asPlane: top })).toEqual({ key: "plane", geom: top });
    expect(slotForPick("tangentAngle", { face: side }, { asPlane: xy })).toEqual({ key: "plane", geom: xy });
  });

  it("sends a curve to the curve, a point to the point, and a circular edge to whichever is still empty", () => {
    expect(slotForPick("normalToCurve", {}, { asCurve: edge })).toEqual({ key: "curve", geom: edge });
    expect(slotForPick("normalToCurve", {}, { asPoint: corner })).toEqual({ key: "point", geom: corner });
    expect(slotForPick("normalToCurve", { curve: edge }, { asCurve: edge, asPoint: edge })).toEqual({ key: "point", geom: edge });
    expect(slotForPick("normalToCurve", {}, { asCurve: edge, asPoint: edge })?.key).toBe("curve");
    expect(slotForPick("curvePlane", {}, { asPlane: xy })).toEqual({ key: "plane", geom: xy });
    expect(slotForPick("curvePlane", { plane: xy }, { asCurve: curve("l1") })).toEqual({ key: "curve", geom: curve("l1") });
    expect(slotForPick("twoCurves", {}, { asCurve: edge })?.key).toBe("curve1");
    expect(slotForPick("twoCurves", { curve1: edge }, { asCurve: curve("l1") })?.key).toBe("curve2");
    expect(slotForPick("twoCurves", { curve1: edge, curve2: curve("l1") }, { asCurve: curve("l2") })?.key).toBe("curve2");
  });

  it("fills two lines, two planes and three planes in order, a centre by any point, and never a path", () => {
    expect(slotForPick("twoLines", {}, { asAxis: xAxis })?.key).toBe("line1");
    expect(slotForPick("twoLines", { line1: xAxis }, { asAxis: edge })?.key).toBe("line2");
    expect(slotForPick("twoPlanes", {}, { asPlane: xy })?.key).toBe("plane1");
    expect(slotForPick("twoPlanes", { plane1: xy }, { asPlane: top })?.key).toBe("plane2");
    expect(slotForPick("threePlanes", { plane1: xy }, { asPlane: top })?.key).toBe("plane2");
    expect(slotForPick("threePlanes", { plane1: xy, plane2: top }, { asPlane: xy })?.key).toBe("plane3");
    expect(slotForPick("threePlanes", { plane1: xy, plane2: top, plane3: xy }, { asPlane: top })?.key).toBe("plane3");
    expect(slotForPick("at", {}, { asPoint: side })).toEqual({ key: "point", geom: side });
    expect(slotForPick("at", {}, { asPlane: xy })).toBeNull();
    expect(slotForPick("planeAlongPath", {}, { asCurve: edge })).toBeNull();
    expect(slotForPick("pointAlongPath", {}, { asCurve: edge })).toBeNull();
  });

  it("keeps the ways of package 4n as they were: a circle's centre is no point of a plane through points", () => {
    expect(slotForPick("threePoints", {}, { asPoint: edge })).toBeNull();
    expect(slotForPick("twoPoints", {}, { asPoint: side })).toBeNull();
    expect(slotForPick("vertex", {}, { asPoint: edge })).toBeNull();
    expect(slotForPick("threePoints", {}, { asPoint: corner })).toEqual({ key: "point1", geom: corner });
    expect(slotForPick("twoPoints", {}, { asPoint: origin })).toEqual({ key: "point1", geom: origin });
  });
});

describe("what a pick of the view is for a way of Block 6", () => {
  const body = (): BodyView => ({
    id: "b1",
    featureId: "f2",
    meshKey: "k",
    preview: false,
    volume: 1,
    area: 1,
    bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } },
    faces: [
      { name: "f2:end", surface: "plane", triangleStart: 0, triangleCount: 0, plane: { point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } } },
      { name: "f4:side:c1", surface: "cylinder", triangleStart: 0, triangleCount: 0 },
      { name: "f5:side:s1", surface: "sphere", triangleStart: 0, triangleCount: 0 },
      { name: "f6:side:t1", surface: "torus", triangleStart: 0, triangleCount: 0 },
      { name: "f7:side:k1", surface: "cone", triangleStart: 0, triangleCount: 0 },
      { name: "f8:side:b1", surface: "bspline", triangleStart: 0, triangleCount: 0 },
    ],
    edges: [
      { name: "e:line", curve: "line", pointStart: 0, pointCount: 3 },
      { name: "e:circle", curve: "circle", pointStart: 3, pointCount: 3 },
      { name: "e:spline", curve: "bspline", pointStart: 6, pointCount: 3 },
      // An older engine does not say the kind of the curve: the polyline decides "straight".
      { name: "e:old-straight", pointStart: 0, pointCount: 3 },
      { name: "e:old-bent", pointStart: 3, pointCount: 3 },
    ],
    mesh: {
      positions: new Float32Array(),
      normals: new Float32Array(),
      indices: new Uint32Array(),
      triangleFace: new Uint32Array(),
      edgePoints: new Float32Array([0, 0, 0, 0, 0, 5, 0, 0, 10, 1, 0, 0, 0, 1, 0, -1, 0, 0, 5, 5, 5, 6, 7, 5, 9, 5, 5]),
    },
  });
  const timeline = faceJoinDocument().timeline;
  const world = { bodies: [body()], timeline };
  const face = (faceId: number) => datumPick({ kind: "face", bodyId: "b1", faceId }, world, "tangent");

  it("tells a face as a face of any surface, as a plane only when flat, as an axis when round about one, and as a point only when a sphere or a torus", () => {
    const pickedPoint = (faceId: number) => ("refusal" in face(faceId) ? undefined : (face(faceId) as { asPoint?: GeomRef }).asPoint);
    // The point field filters faces to sphere and torus only (the engine takes no other face as a point).
    expect([0, 1, 2, 3, 4, 5].map((i) => pickedPoint(i) !== undefined)).toEqual([false, false, true, true, false, false]);
    expect(face(0)).toMatchObject({ asFace: { surface: "plane" }, asPlane: top });
    expect(face(0)).not.toHaveProperty("asAxis");
    expect(face(1)).toMatchObject({ asFace: { surface: "cylinder" }, asAxis: side });
    expect(face(3)).toMatchObject({ asFace: { surface: "torus" }, asAxis: expect.anything(), asPoint: expect.anything() });
    expect(face(5)).toEqual({ asFace: { geom: { kind: "bodyFace", face: { body: "b1", face: "f8:side:b1" } }, surface: "bspline" } });
    // A face is a point for an extended way only; the basic ways read it as before.
    expect(datumPick({ kind: "face", bodyId: "b1", faceId: 2 }, world)).toEqual({ refusal: "faceUnsuitable" });
    expect(datumPick({ kind: "face", bodyId: "b1", faceId: 2 }, world, "threePoints")).toEqual({ refusal: "faceUnsuitable" });
  });

  it("tells an edge as a curve always, as an axis when straight (by the kind of its curve), as a point when circular", () => {
    const pick = (edgeId: number, method: DatumMethod = "normalToCurve") => datumPick({ kind: "edge", bodyId: "b1", edgeId }, world, method);
    expect(pick(0)).toEqual({ asCurve: { kind: "bodyEdge", edge: { body: "b1", edge: "e:line" } }, asAxis: { kind: "bodyEdge", edge: { body: "b1", edge: "e:line" } } });
    expect(pick(1)).toEqual({ asCurve: { kind: "bodyEdge", edge: { body: "b1", edge: "e:circle" } }, asPoint: { kind: "bodyEdge", edge: { body: "b1", edge: "e:circle" } } });
    expect(Object.keys(pick(2))).toEqual(["asCurve"]);
    expect(Object.keys(pick(3)).sort()).toEqual(["asAxis", "asCurve"]);
    expect(Object.keys(pick(4))).toEqual(["asCurve"]);
    expect(pick(1, "offset")).toEqual({ refusal: "edgeNotStraight" });
    expect(datumPick({ kind: "edge", bodyId: "b1", edgeId: 9 }, world, "twoCurves")).toEqual({ refusal: "unknown" });
  });

  it("tells a sketch curve as a curve, a line also as an axis, a circle or an arc also as a point; a text is none", () => {
    const sketchDoc = faceJoinDocument();
    const sketch = sketchDoc.timeline.find((f) => f.type === "sketch");
    if (sketch?.type !== "sketch") throw new Error("the fixture has a sketch");
    const first = sketch.sketch.lines[0]!;
    const n = Number(first.id.slice(1));
    const pick = (entityId: number, method: DatumMethod) => datumPick({ kind: "sketch", sketchId: sketch.id, entityId }, { bodies: [], timeline: sketchDoc.timeline }, method);
    expect(pick(n, "twoCurves")).toEqual({ asCurve: { kind: "sketchCurve", sketch: sketch.id, curve: first.id }, asAxis: { kind: "sketchCurve", sketch: sketch.id, curve: first.id } });
    expect(pick(n, "offset")).toEqual({ asAxis: { kind: "sketchCurve", sketch: sketch.id, curve: first.id } });
    expect(pick(9999, "twoCurves")).toEqual({ refusal: "wrongKind" });
    expect(datumPick({ kind: "sketch", sketchId: "nope", entityId: 1 }, world, "twoCurves")).toEqual({ refusal: "unknown" });
    // A circle of the sketch is a curve and has a centre.
    const withCircle = { ...sketch, sketch: { ...sketch.sketch, circles: [{ id: "c7", center: sketch.sketch.points[0]!.id, radius: 3 }] } } as unknown as typeof sketch;
    const circleWorld = { bodies: [], timeline: [withCircle] };
    expect(datumPick({ kind: "sketch", sketchId: sketch.id, entityId: 7 }, circleWorld, "at")).toMatchObject({ asCurve: { curve: "c7" }, asPoint: { curve: "c7" } });
  });

  it("reads planes, construction steps and corners as before, whatever the method", () => {
    for (const method of ["tangent", "at", "twoPlanes"] as const) {
      expect(datumPick({ kind: "plane", plane: "xz" }, world, method)).toEqual({ asPlane: { kind: "originPlane", plane: "xz" } });
      expect(datumPick({ kind: "construction", stepId: "origin:point" }, world, method)).toEqual(datumPick({ kind: "construction", stepId: "origin:point" }, world));
      expect(datumPick({ kind: "body", bodyId: "b1" }, world, method)).toEqual({ refusal: "wrongKind" });
    }
  });
});

describe("the switch that keeps a way out of the toolbar", () => {
  afterEach(() => {
    vi.doUnmock("../../../app/src/steps/construction-common/ready-planes.ts");
    vi.doUnmock("../../../app/src/steps/construction-common/ready-axes.ts");
    vi.doUnmock("../../../app/src/steps/construction-common/ready-points.ts");
    vi.resetModules();
  });

  it("offers every way of Block 6 and of package 4n, each with a tool of its own in the toolbar (the lists as shipped)", async () => {
    expect(BLOCK6.filter(isMethodReady)).toEqual([...BLOCK6]);
    for (const m of ["offset", "angle", "midplane", "threePoints", "faceAxis", "edge", "twoPoints", "vertex"] as const) expect(isMethodReady(m)).toBe(true);
    const { default: tools } = await import("../../../app/src/screens/main/toolbar/construction.ts");
    expect((tools as readonly { id: string }[]).map((tool) => tool.id).sort()).toEqual(
      [
        "constructionPlane-offset",
        "constructionPlane-angle",
        "constructionPlane-midplane",
        "constructionPlane-threePoints",
        "constructionPlane-tangent",
        "constructionPlane-tangentAngle",
        "constructionPlane-normalToCurve",
        "constructionPlane-twoLines",
        "constructionPlane-alongPath",
        "constructionAxis-faceAxis",
        "constructionAxis-edge",
        "constructionAxis-twoPoints",
        "constructionAxis-normalToFace",
        "constructionAxis-twoPlanes",
        "constructionPoint-vertex",
        "constructionPoint-at",
        "constructionPoint-twoCurves",
        "constructionPoint-threePlanes",
        "constructionPoint-curvePlane",
        "constructionPoint-alongPath",
      ].sort(),
    );
  });

  it("with every list empty, offers none of the ways of Block 6 and only the ways of package 4n", async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/construction-common/ready-planes.ts", () => ({ READY_PLANE_METHODS: [] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-axes.ts", () => ({ READY_AXIS_METHODS: [] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-points.ts", () => ({ READY_POINT_METHODS: [] }));
    const ready = await import("../../../app/src/steps/construction-common/ready.ts");
    expect(BLOCK6.filter(ready.isMethodReady)).toEqual([]);
    for (const m of ["offset", "angle", "midplane", "threePoints", "faceAxis", "edge", "twoPoints", "vertex"] as const) expect(ready.isMethodReady(m)).toBe(true);
    const { default: tools } = await import("../../../app/src/screens/main/toolbar/construction.ts");
    expect((tools as readonly { id: string }[]).map((tool) => tool.id)).toEqual([
      "constructionPlane-offset",
      "constructionPlane-angle",
      "constructionPlane-midplane",
      "constructionPlane-threePoints",
      "constructionAxis-faceAxis",
      "constructionAxis-edge",
      "constructionAxis-twoPoints",
      "constructionPoint-vertex",
    ]);
  });

  it("shows a way once its package lists it, in its place among the others, and nothing else changes", async () => {
    vi.resetModules();
    vi.doMock("../../../app/src/steps/construction-common/ready-planes.ts", () => ({ READY_PLANE_METHODS: ["tangent", "planeAlongPath"] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-axes.ts", () => ({ READY_AXIS_METHODS: [] }));
    vi.doMock("../../../app/src/steps/construction-common/ready-points.ts", () => ({ READY_POINT_METHODS: ["at"] }));
    const ready = await import("../../../app/src/steps/construction-common/ready.ts");
    expect(ready.isMethodReady("tangent")).toBe(true);
    expect(ready.isMethodReady("planeAlongPath")).toBe(true);
    expect(ready.isMethodReady("at")).toBe(true);
    expect(ready.isMethodReady("twoLines")).toBe(false);
    expect(ready.isMethodReady("twoPlanes")).toBe(false);
    const { shownConstructionTools } = await import("../../../app/src/screens/main/toolbar/construction.ts");
    const shown = shownConstructionTools();
    // The register sorts by rank: the tangent plane sits after the midplane, the path plane after the plane through three points.
    expect([...shown].sort((x, y) => x.rank - y.rank).map((tool) => tool.id)).toEqual([
      "constructionPlane-offset",
      "constructionPlane-angle",
      "constructionPlane-midplane",
      "constructionPlane-tangent",
      "constructionPlane-threePoints",
      "constructionPlane-alongPath",
      "constructionAxis-faceAxis",
      "constructionAxis-edge",
      "constructionAxis-twoPoints",
      "constructionPoint-vertex",
      "constructionPoint-at",
    ]);
    // Not one of them is a button of its own: they stay in the group's menu.
    expect(shown.filter((tool) => tool.button).map((tool) => tool.id)).toEqual(["constructionPlane-offset"]);
  });
});

function setup(type: "constructionPlane" | "constructionPoint") {
  const engine = fakeEngine({});
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type, defaultName: (n) => `${type === "constructionPlane" ? "Ebene" : "Punkt"}${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { command, store: model.document, model };
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const noActions = {
  clear: () => undefined,
  clearPath: () => undefined,
  setPosition: () => undefined,
  setFlip: () => undefined,
  setWhichText: () => undefined,
  originPoint: () => undefined,
  number: { unit: "mm", unitName: "Millimeter", decimalComma: true, onText: () => undefined, names: null },
};

describe("a plane along a path in its command and dialog", () => {
  it("starts at a share of 0.5 with no path, takes the links one by one, and commits one undo step", async () => {
    const { command, store } = setup("constructionPlane");
    const depth = undoDepth(store);
    command.begin("planeAlongPath");
    let s = command.getState();
    expect(s).toMatchObject({ method: "planeAlongPath", text: "0,5", extras: { position: "fraction", flip: false, which: 0 } });
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true).text).toBe(t("steps.constructionPlane.hintAlongPath"));
    command.setPath([curve("l1")]);
    command.setPath([curve("l1"), curve("l2")]);
    await settle();
    s = command.getState();
    expect(s.refs.path).toEqual([curve("l1"), curve("l2")]);
    expect(canConfirm(s)).toBe(true);
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "alongPath", path: [curve("l1"), curve("l2")], position: { mode: "fraction", fraction: { value: 0.5 } } });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("switches the position to a distance of 10 mm and back, keeps the path, and writes the flip only when it is on", async () => {
    const { command, store } = setup("constructionPlane");
    command.begin("planeAlongPath");
    command.setPath([curve("l1")]);
    command.setPosition("distance");
    expect(command.getState()).toMatchObject({ text: "10", extras: { position: "distance" } });
    expect(command.getState().refs.path).toEqual([curve("l1")]);
    command.setText("12,5");
    command.setFlip(true);
    await settle();
    expect(command.feature()?.type === "constructionPlane" && command.feature()).toMatchObject({ definition: { kind: "alongPath", position: { mode: "distance", distance: { value: 12.5, unit: "mm" } }, flip: true } });
    command.setPosition("fraction");
    expect(command.getState()).toMatchObject({ text: "0,5", extras: { position: "fraction", flip: true } });
    command.setFlip(false);
    expect((command.feature() as ConstructionPlaneFeature).definition).not.toHaveProperty("flip");
    expect(await command.confirm()).toBe(true);
    const id = store.getSnapshot().timeline.at(-1)!.id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "planeAlongPath", text: "0,5", extras: { position: "fraction", flip: false } });
    command.cancel();
  });

  it("opens a stored distance and a stored flip for editing", async () => {
    const { command, store } = setup("constructionPlane");
    command.begin("planeAlongPath");
    command.setPath([curve("l3")]);
    command.setPosition("distance");
    command.setText("4");
    command.setFlip(true);
    await settle();
    expect(await command.confirm()).toBe(true);
    command.edit(store.getSnapshot().timeline.at(-1)!.id);
    expect(command.getState()).toMatchObject({ text: "4", extras: { position: "distance", flip: true }, refs: { path: [curve("l3")] } });
    command.cancel();
  });

  it("says a share outside 0 to 1 and a negative distance, and holds OK back", async () => {
    const { command } = setup("constructionPlane");
    command.begin("planeAlongPath");
    command.setPath([curve("l1")]);
    await settle();
    command.setText("1,5");
    let s = command.getState();
    expect(positionProblem(s)).toBe("fractionRange");
    expect(canConfirm(s)).toBe(false);
    expect(datumMessage(t, s, true)).toEqual({ text: t("steps.constructionPlane.fractionRange"), problem: true });
    expect(datumMessage(tEn, s, false).text).toBe(tEn("steps.constructionPlane.fractionRange"));
    command.setText("1");
    expect(positionProblem(command.getState())).toBeNull();
    command.setPosition("distance");
    command.setText("-3");
    s = command.getState();
    expect(positionProblem(s)).toBe("distanceRange");
    expect(canConfirm(s)).toBe(false);
    command.setText("3 mm");
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    command.cancel();
  });

  it("reads a formula for the share and for the distance, each at its own place in the definition", () => {
    const seen: string[] = [];
    const engine = fakeEngine({});
    const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    const command = new DatumCommand(model, {
      type: "constructionPlane",
      defaultName: (n) => `Ebene${n}`,
      settings: () => model.document.getSnapshot().settings,
      decimalComma: false,
      scope: (_id, field) => {
        seen.push(field);
        return { resolve: () => null } as unknown as ReturnType<NonNullable<ConstructionScope>>;
      },
    });
    command.begin("planeAlongPath");
    command.setText("1/4");
    command.setPosition("distance");
    command.setText("5 mm");
    command.cancel();
    expect(seen).toEqual(expect.arrayContaining(["position/fraction", "position/distance"]));
    expect(command.getState().phase).toBe("idle");
  });

  it("lists the path, the position choice, the number and the flip box, in that order, with the chosen links named", () => {
    const { command, store } = setup("constructionPlane");
    command.begin("planeAlongPath");
    command.setPath([curve("l1"), edge]);
    const fields = datumFields(t, command.getState(), datumWords(t, store.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["path", "position", "fraction", "flip"]);
    expect(fields[0]).toMatchObject({ type: "pick", kind: "curve", multiple: true, testId: "construction-path" });
    const pathField = fields[0];
    if (pathField?.type !== "pick") throw new Error("the path is a pick field");
    expect(pathField.chosen).toHaveLength(2);
    expect(pathField.chosen[0]).toMatch(/^1 · /);
    expect(fields[1]).toMatchObject({ type: "choice", value: "fraction" });
    expect(fields[2]).toMatchObject({ type: "number", value: "0,5", unit: "" });
    expect(fields[3]).toMatchObject({ type: "check", checked: false });
    // The words of the option stand once, in the check box: the row has no name of its own that would repeat them.
    expect(fields[3]).toMatchObject({ label: "", text: "Pfad umkehren" });
    command.setPosition("distance");
    const distance = datumFields(t, command.getState(), datumWords(t, store.getSnapshot()), noActions);
    expect(distance.map((f) => f.id)).toEqual(["path", "position", "distance", "flip"]);
    expect(distance[2]).toMatchObject({ type: "length", unit: "mm" });
    command.cancel();
  });

  it("takes the path out again with an empty list, and the preview then waits for a path", () => {
    const { command } = setup("constructionPlane");
    command.begin("planeAlongPath");
    command.setPath([curve("l1")]);
    expect(command.feature()).not.toBeNull();
    command.setPath([]);
    expect(command.getState().refs).toEqual({});
    expect(command.feature()).toBeNull();
    command.cancel();
  });
});

type ConstructionScope = ConstructorParameters<typeof DatumCommand>[1]["scope"];

describe("a point at a crossing in its command and dialog", () => {
  it("counts the crossing from 1 in the field and from 0 in the step", async () => {
    const { command, store } = setup("constructionPoint");
    command.begin("twoCurves");
    expect(command.getState()).toMatchObject({ whichText: "1", whichOk: true, extras: { which: 0 } });
    command.setRef("curve1", curve("l1"));
    command.setRef("curve2", curve("l2"));
    command.setWhichText("3");
    expect(command.getState()).toMatchObject({ whichText: "3", whichOk: true, extras: { which: 2 } });
    await settle();
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "twoCurves", curve1: curve("l1"), curve2: curve("l2"), which: 2 });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ method: "twoCurves", whichText: "3", extras: { which: 2 } });
    command.cancel();
  });

  it("leaves the first crossing out of the step, and holds OK back for a number that is no whole number from 1", async () => {
    const { command } = setup("constructionPoint");
    command.begin("curvePlane");
    command.setRef("curve", curve("l1"));
    command.setRef("plane", xy);
    await settle();
    expect(command.feature()?.type === "constructionPoint" && command.feature()?.definition).toEqual({ kind: "curvePlane", curve: curve("l1"), plane: xy });
    for (const bad of ["0", "-1", "1,5", "x", "", "99999"]) {
      command.setWhichText(bad);
      const s = command.getState();
      expect([bad, s.whichOk, canConfirm(s)]).toEqual([bad, false, false]);
      expect(datumMessage(t, s, true)).toEqual({ text: t("steps.constructionPoint.whichInvalid"), problem: true });
    }
    // The step keeps the last number that read.
    command.setWhichText("2");
    expect(command.getState()).toMatchObject({ whichOk: true });
    expect((command.feature() as ConstructionPointFeature).definition).toMatchObject({ which: 1 });
    expect(parseWhich(" 7 ")).toBe(7);
    expect(parseWhich("1e1")).toBeNull();
    command.cancel();
  });

  it("lists the two curves and the crossing number, a three-plane point its three planes, and the centre one field", () => {
    const { command, store } = setup("constructionPoint");
    const words = datumWords(t, store.getSnapshot());
    command.begin("twoCurves");
    const fields = datumFields(t, command.getState(), words, noActions);
    expect(fields.map((f) => f.id)).toEqual(["curve1", "curve2", "which"]);
    // The crossing is chosen with the browse bar; the engine has not said how many there are yet.
    expect(fields[2]).toMatchObject({ type: "browse", text: "1 von –", testId: "construction-which" });
    command.cancel();
    command.begin("threePlanes");
    expect(datumFields(t, command.getState(), words, noActions).map((f) => f.id)).toEqual(["plane1", "plane2", "plane3"]);
    command.cancel();
    command.begin("at");
    const at = datumFields(t, command.getState(), words, noActions);
    expect(at.map((f) => f.id)).toEqual(["point"]);
    expect(at[0]).toMatchObject({ type: "pick", kind: "point", emptyText: t("steps.constructionPoint.noPoint") });
    command.cancel();
  });

  it("makes a point along a path with the share of the path as a distance when asked", async () => {
    const { command, store } = setup("constructionPoint");
    command.begin("pointAlongPath");
    command.setPath([edge]);
    command.setPosition("distance");
    command.setText("2");
    await settle();
    expect(await command.confirm()).toBe(true);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPointFeature).definition).toEqual({ kind: "alongPath", path: [edge], position: { mode: "distance", distance: { value: 2, unit: "mm" } } });
  });
});

describe("planes and axes of Block 6 in their command", () => {
  it("makes a tangent plane at an angle with the angle starting at 90°", async () => {
    const { command, store } = setup("constructionPlane");
    command.begin("tangentAngle");
    expect(command.getState()).toMatchObject({ text: "90", value: { ok: true, value: START_ANGLE } });
    command.setRef("face", side);
    command.setRef("plane", xy);
    command.setText("30");
    await settle();
    expect(await command.confirm()).toBe(true);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature).definition).toEqual({ kind: "tangentAngle", face: { body: "b1", face: "f4:side:c1" }, plane: xy, angle: { value: 30, unit: "deg" } });
  });

  it("makes an axis normal to a face, and a plane through two lines, from the references alone", async () => {
    const axis = (() => {
      const engine = fakeEngine({});
      const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
      return { model, command: new DatumCommand(model, { type: "constructionAxis", defaultName: (n) => `Achse${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null) };
    })();
    axis.command.begin("normalToFace");
    axis.command.setRef("face", top);
    axis.command.setRef("point", corner);
    await settle();
    expect(await axis.command.confirm()).toBe(true);
    expect((axis.model.document.getSnapshot().timeline.at(-1) as ConstructionAxisFeature).definition).toEqual({ kind: "normalToFace", face: { body: "b1", face: "f2:end" }, point: corner });

    const { command, store } = setup("constructionPlane");
    command.begin("twoLines");
    command.setRef("line1", xAxis);
    command.setRef("line2", curve("l1"));
    await settle();
    expect(await command.confirm()).toBe(true);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature).definition).toEqual({ kind: "twoLines", line1: xAxis, line2: curve("l1") });
  });

  it("shows the number of a value in its own kind: a share as typed, a length in the document unit", () => {
    const settings = { lengthUnit: "mm" as const };
    expect(valueText({ value: 0.25 }, "scalar", settings, true)).toBe("0,25");
    expect(valueText({ value: 0.25 }, "scalar", settings, false)).toBe("0.25");
    expect(valueText({ value: 1 / 3 }, "scalar", settings, false)).toBe("0.333333");
    expect(valueText({ value: 0.5, expression: "1/2" }, "scalar", settings, false)).toBe("1/2");
    expect(valueText({ value: 12.5, unit: "mm" }, "length", settings, true)).toBe("12,5");
  });
});
