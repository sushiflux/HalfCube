// From the stored side of a joint to its frame (assembly/joint-frames.ts): every kind of reference, the way through occurrences into the part's coordinates,
// the stored direction X, the exact geometry the engine measures, and the lost references ("Bezug fehlt") with their reasons.
import { describe, expect, it } from "vitest";
import { tupleOf, xyzOf } from "../../../app/src/assembly/doc-vectors.ts";
import { ExactCache, resolveJointFrames, viewJointFrames, type ExactRef, type FrameContext, type JointFrames, type SideFrame } from "../../../app/src/assembly/joint-frames.ts";
import type { HalfCubeDocument, Joint, JointSide } from "../../../app/src/document/types.ts";
import type { MeasuredItem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { originSketchFrame } from "../../../app/src/model/sketch-frames.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { body, cabinet, cabinetView, view } from "./joint-scene.ts";

const close = (a: readonly number[], b: readonly number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 9));
const ok = (s: SideFrame | undefined) => {
  if (s?.state !== "ok") throw new Error(`no frame: ${JSON.stringify(s)}`);
  return s;
};

/** The cabinet document with extra steps (only what frame resolution reads of them: id, kind, component and a sketch). */
function withSteps(doc: HalfCubeDocument): HalfCubeDocument {
  const sketch = {
    id: "s20",
    type: "sketch",
    name: "Skizze",
    component: "h1",
    visible: true,
    plane: { kind: "originPlane", plane: "xz" },
    sketch: {
      points: [
        { id: "p1", x: 10, y: 20 },
        { id: "p2", x: 30, y: 20 },
        { id: "pc", x: 5, y: 5 },
      ],
      lines: [{ id: "l1", p1: "p1", p2: "p2" }],
      circles: [{ id: "c1", center: "pc", radius: 3 }],
      splines: [{ id: "sp1", points: ["p1", "p2"] }],
      constraints: [],
    },
  };
  const step = (id: string, type: string, component: string) => ({ id, type, name: id, component });
  return { ...doc, timeline: [...doc.timeline, sketch, step("f21", "constructionAxis", "h1"), step("f22", "coordinateSystem", "h1"), step("f23", "constructionPoint", "root"), step("f24", "curve3d", "h1")] as never };
}

const steps: StepStatus[] = [
  { featureId: "f21", state: "ok", cached: false, ms: 0, datum: { kind: "axis", origin: xyzOf([1, 2, 3]), direction: xyzOf([0, 2, 0]) } },
  { featureId: "f22", state: "ok", cached: false, ms: 0, frame: { origin: xyzOf([5, 0, 0]), u: xyzOf([0, 1, 0]), v: xyzOf([0, 0, 1]), normal: xyzOf([1, 0, 0]) } },
  { featureId: "f23", state: "error", cached: false, ms: 0, datum: { kind: "point", origin: xyzOf([9, 9, 9]) } },
];

/** One side on the door (placed by i1 in the root) and the cabinet's own geometry on the other. */
const on = (ref: JointSide["ref"], path = ["i1"], x?: Vec3): Joint => ({
  id: "j50",
  name: "Probe",
  in: "root",
  kind: "revolute",
  a: { path: [], ref: { kind: "originPoint" } },
  b: { path, ref, ...(x ? { x: xyzOf(x) } : {}) },
  moves: "b",
  values: [0],
});

function frameOf(ref: JointSide["ref"], options: { path?: string[]; x?: Vec3; ctx?: FrameContext } = {}): SideFrame {
  const ctx = options.ctx ?? { doc: withSteps(cabinet()), view: { ...cabinetView(), steps } };
  const j = on(ref, options.path, options.x);
  return viewJointFrames(ctx, [j]).get(j.id)!.b;
}

describe("every kind of reference", () => {
  it("the origin: planes with their own X, axes and the point", () => {
    for (const plane of ["xy", "xz", "yz"] as const) {
      const f = ok(frameOf({ kind: "originPlane", plane })).frame;
      const o = originSketchFrame(plane);
      close(f.z, tupleOf(o.normal));
      close(f.x, tupleOf(o.u));
    }
    close(ok(frameOf({ kind: "originAxis", axis: "y" })).frame.z, [0, 1, 0]);
    const point = ok(frameOf({ kind: "originPoint" }));
    close(point.frame.origin, [0, 0, 0]);
    close(point.frame.z, [0, 0, 1]);
    close(point.frame.x, [1, 0, 0]);
    expect(point.xDerived).toBe(false);
  });

  it("construction steps and coordinate systems: their datum and frame from the rebuild; a failed step is lost", () => {
    const axis = ok(frameOf({ kind: "construction", step: "f21" }));
    close(axis.frame.origin, [1, 2, 3]);
    close(axis.frame.z, [0, 1, 0]);
    expect(axis.xDerived).toBe(true);
    const system = ok(frameOf({ kind: "coordinateSystem", step: "f22", part: "origin" })).frame;
    close(system.origin, [5, 0, 0]);
    close(system.z, [1, 0, 0]);
    close(system.x, [0, 1, 0]);
    close(ok(frameOf({ kind: "coordinateSystem", step: "f22", part: "z" })).frame.z, [1, 0, 0]);
    close(ok(frameOf({ kind: "coordinateSystem", step: "f22", part: "x" })).frame.z, [0, 1, 0]);
    close(ok(frameOf({ kind: "coordinateSystem", step: "f22", part: "y" })).frame.z, [0, 0, 1]);
    close(ok(frameOf({ kind: "coordinateSystem", step: "f22", part: "xz" })).frame.z, [0, 0, -1]);
    // f23 failed in the last rebuild and lies in the root's space, not the door's.
    expect(frameOf({ kind: "construction", step: "f23" }, { path: [] })).toEqual({ state: "lost", reason: "missing" });
    expect(frameOf({ kind: "construction", step: "f99" })).toEqual({ state: "lost", reason: "missing" });
  });

  it("body faces, edges and corners: a plane's point and normal, a straight edge's middle and direction, a corner", () => {
    const ctx = { doc: cabinet(), view: view([body("b1", "f1", [{ name: "f1:end", point: [0, 0, 5], normal: [0, 0, 1] }, { name: "f1:side", surface: "cylinder" }], [{ name: "f1:e1", from: [0, 0, 0], to: [10, 0, 0] }, { name: "f1:rim", from: [0, 0, 0], to: [0, 0, 0], curve: "circle" }], [{ name: "f1:p1", point: [4, 5, 6] }])]) };
    const face = ok(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:end" } }, { ctx, x: [0, 1, 0] }));
    close(face.frame.origin, [0, 0, 5]);
    close(face.frame.z, [0, 0, 1]);
    close(face.frame.x, [0, 1, 0]);
    expect(face.xDerived).toBe(false);
    const line = ok(frameOf({ kind: "bodyEdge", edge: { body: "b1", edge: "f1:e1" } }, { ctx }));
    close(line.frame.origin, [5, 0, 0]);
    close(line.frame.z, [1, 0, 0]);
    close(ok(frameOf({ kind: "bodyVertex", vertex: { body: "b1", vertex: "f1:p1" } }, { ctx })).frame.origin, [4, 5, 6]);
    // A curved face and a circle need the engine: without one they are lost, never guessed.
    expect(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:side" } }, { ctx })).toEqual({ state: "lost", reason: "missing" });
    expect(frameOf({ kind: "bodyEdge", edge: { body: "b1", edge: "f1:rim" } }, { ctx })).toEqual({ state: "lost", reason: "missing" });
    expect(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:gone" } }, { ctx })).toEqual({ state: "lost", reason: "missing" });
  });

  it("a face that was split into two pieces is ambiguous, one piece left of it is found", () => {
    const two = { doc: cabinet(), view: view([body("b1", "f1", [{ name: "f1:end#1", point: [0, 0, 5], normal: [0, 0, 1] }, { name: "f1:end#2", point: [9, 0, 5], normal: [0, 0, 1] }], [])]) };
    expect(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:end" } }, { ctx: two, x: [1, 0, 0] })).toEqual({ state: "lost", reason: "ambiguous" });
    const one = { doc: cabinet(), view: view([body("b1", "f1", [{ name: "f1:end#2", point: [9, 0, 5], normal: [0, 0, 1] }], [])]) };
    close(ok(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:end" } }, { ctx: one, x: [1, 0, 0] })).frame.origin, [9, 0, 5]);
  });

  it("sketch points and curves: on the sketch's plane, a line as an axis, a circle at its centre about the plane's normal", () => {
    const xz = originSketchFrame("xz");
    const at = (u: number, v: number): Vec3 => {
      const [o, du, dv] = [tupleOf(xz.origin), tupleOf(xz.u), tupleOf(xz.v)];
      return [0, 1, 2].map((i) => o[i]! + du[i]! * u + dv[i]! * v) as unknown as Vec3;
    };
    const point = ok(frameOf({ kind: "sketchPoint", sketch: "s20", point: "p1" }));
    close(point.frame.origin, at(10, 20));
    close(point.frame.z, tupleOf(xz.normal));
    const line = ok(frameOf({ kind: "sketchCurve", sketch: "s20", curve: "l1" }));
    close(line.frame.origin, at(20, 20));
    close(line.frame.z, tupleOf(xz.u));
    const circle = ok(frameOf({ kind: "sketchCurve", sketch: "s20", curve: "c1" }));
    close(circle.frame.origin, at(5, 5));
    close(circle.frame.z, tupleOf(xz.normal));
    expect(frameOf({ kind: "sketchCurve", sketch: "s20", curve: "sp1" })).toEqual({ state: "lost", reason: "unsuitable" });
    expect(frameOf({ kind: "sketchPoint", sketch: "s20", point: "p9" })).toEqual({ state: "lost", reason: "missing" });
  });

  it("a 3D curve gives no frame, and a mesh body neither", () => {
    expect(frameOf({ kind: "curve3d", step: "f24" })).toEqual({ state: "lost", reason: "unsuitable" });
    const mesh = { doc: cabinet(), view: view([{ ...body("b1", "f1", [{ name: "f1:end", point: [0, 0, 5], normal: [0, 0, 1] }], []), kind: "mesh" as const }]) };
    expect(frameOf({ kind: "bodyFace", face: { body: "b1", face: "f1:end" } }, { ctx: mesh })).toEqual({ state: "lost", reason: "unsuitable" });
  });
});

describe("the space of a side", () => {
  it("geometry of another space is never read: the door's side cannot name the cabinet's body", () => {
    expect(frameOf({ kind: "bodyEdge", edge: { body: "b5", edge: "f5:hinge1" } })).toEqual({ state: "lost", reason: "otherSpace" });
    expect(frameOf({ kind: "bodyEdge", edge: { body: "b1", edge: "f1:hinge1" } }, { path: [] })).toEqual({ state: "lost", reason: "otherSpace" });
    expect(frameOf({ kind: "bodyEdge", edge: { body: "b1", edge: "f1:hinge1" } }, { path: ["i9"] })).toEqual({ state: "lost", reason: "path" });
  });

  it("a way through occurrences carries the geometry into the coordinates of the first one, and keeps it as it is for the stored X", () => {
    // i3 places h3 in the root; i2 places h1 in h3, moved by (10, 0, -5) and turned a quarter about Z.
    const f = ok(frameOf({ kind: "bodyEdge", edge: { body: "b1", edge: "f1:hinge1" } }, { path: ["i3", "i2"], x: [1, 0, 0] }));
    expect(f.state).toBe("ok");
    close(f.local.origin, [0, 0, 20]);
    close(f.local.x, [1, 0, 0]);
    close(f.frame.origin, [10, 0, 15]);
    close(f.frame.z, [0, 0, 1]);
    close(f.frame.x, [0, 1, 0]);
  });
});

describe("the exact geometry of curved faces and circles", () => {
  const ctx = { doc: cabinet(), view: view([body("b1", "f1", [{ name: "f1:side", surface: "cylinder" }, { name: "f1:ball", surface: "sphere" }, { name: "f1:free", surface: "bspline" }], [{ name: "f1:rim", from: [0, 0, 0], to: [0, 0, 0], curve: "circle" }])]) };
  const measured: Record<string, MeasuredItem> = {
    "f1:side": { kind: "face", surface: "cylinder", center: xyzOf([1, 1, 0]), direction: xyzOf([0, 0, 1]), radius: 4 },
    "f1:rim": { kind: "edge", curve: "circle", center: xyzOf([0, 0, 7]), direction: xyzOf([0, 1, 0]), radius: 2 },
    "f1:ball": { kind: "face", surface: "sphere", center: xyzOf([3, 3, 3]), radius: 2 },
  };
  const joints = (names: string[]): Joint[] =>
    names.map((name, i) => ({ ...on(name === "f1:rim" ? { kind: "bodyEdge", edge: { body: "b1", edge: name } } : { kind: "bodyFace", face: { body: "b1", face: name } }), id: `j${60 + i}` }));

  it("are asked of the engine once per body, mesh key and name, and give the centre and the axis", async () => {
    let asked = 0;
    const cache = new ExactCache();
    const measure = async (ref: ExactRef) => {
      asked++;
      return measured[ref.kind === "bodyFace" ? ref.face.face : ref.edge.edge]!;
    };
    const list = joints(["f1:side", "f1:rim", "f1:ball"]);
    const first: Map<string, JointFrames> = await resolveJointFrames(ctx, list, { measure, cache });
    close(ok(first.get("j60")!.b).frame.origin, [1, 1, 0]);
    close(ok(first.get("j60")!.b).frame.z, [0, 0, 1]);
    close(ok(first.get("j61")!.b).frame.z, [0, 1, 0]);
    close(ok(first.get("j62")!.b).frame.origin, [3, 3, 3]);
    expect(asked).toBe(3);
    await resolveJointFrames(ctx, list, { measure, cache });
    expect(asked).toBe(3);
  });

  it("a free-form face is unsuitable, and what the engine cannot find is lost with its reason", async () => {
    const list = joints(["f1:free", "f1:side"]);
    const frames = await resolveJointFrames(ctx, list, { measure: async () => ({ kind: "face", problem: { code: "reference_ambiguous", message: "two" } }) });
    expect(frames.get("j60")!.b).toEqual({ state: "lost", reason: "unsuitable" });
    expect(frames.get("j61")!.b).toEqual({ state: "lost", reason: "ambiguous" });
    const failed = await resolveJointFrames(ctx, [list[1]!], {
      measure: async () => {
        throw new Error("engine gone");
      },
    });
    expect(failed.get("j61")!.b).toEqual({ state: "lost", reason: "missing" });
  });
});
