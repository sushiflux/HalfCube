// A cabinet with a door on two hinges and a drawer on two slides, as a document with joints and the model view of a rebuild, for the tests of joint-frames.ts,
// apply-joints.ts, joint-edit.ts and their run against the real engine.
//
// The cabinet is the root's own body b5; the door is component h1 (body b1), placed by i1 in the root; the drawer is component h4 (body b4), placed by i5. The
// hinge axes are vertical through the origin (edges f5:hinge1 and f5:hinge2 of the cabinet, f1:hinge1 and f1:hinge2 of the door); the slides are faces whose
// normal is +X at y = -20 and y = +20. Every body is given in the coordinates of its own space, as the engine answers it.
import { withCurrentFormat } from "../../../app/src/document/create.ts";
import type { HalfCubeDocument, Joint, JointSide } from "../../../app/src/document/types.ts";
import type { AssemblyResult, AssemblySolveCommand, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import type { BodyView, ModelView } from "../../../app/src/model/editors.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";
import { jointBase } from "../../fixtures/engine/joint-cases.ts";

const xyz = ([x, y, z]: Vec3) => ({ x, y, z });

export interface Edge {
  name: string;
  from: Vec3;
  to: Vec3;
  curve?: "line" | "circle";
}
export interface Face {
  name: string;
  point?: Vec3;
  normal?: Vec3;
  surface?: "plane" | "cylinder" | "cone" | "sphere" | "torus" | "bspline";
}

/** A body of the view with just what frame resolution reads. */
export function body(id: string, step: string, faces: Face[], edges: Edge[], vertices: { name: string; point: Vec3 }[] = [], meshKey = `${id}-1`): BodyView {
  const points = edges.flatMap((e) => [...e.from, ...e.to]);
  return {
    id,
    featureId: step,
    meshKey,
    preview: false,
    volume: 1,
    area: 1,
    bbox: { min: xyz([0, 0, 0]), max: xyz([1, 1, 1]) },
    faces: faces.map((f) => ({ name: f.name, surface: f.surface ?? "plane", triangleStart: 0, triangleCount: 0, ...(f.point && f.normal ? { plane: { point: xyz(f.point), normal: xyz(f.normal) } } : {}) })),
    edges: edges.map((e, i) => ({ name: e.name, curve: e.curve ?? "line", pointStart: i * 2, pointCount: 2 })),
    vertices: vertices.map((v) => ({ name: v.name, point: xyz(v.point) })),
    mesh: { positions: new Float32Array(), normals: new Float32Array(), indices: new Uint32Array(), triangleFace: new Uint32Array(), edgePoints: new Float64Array(points) },
  };
}

export const view = (bodies: BodyView[], steps: StepStatus[] = []): Pick<ModelView, "steps" | "bodies"> => ({ bodies, steps });

/** The rebuild of the cabinet; `hingeX` moves the cabinet's hinge axis (a dimension that changed), `without` leaves out edges and faces by name. */
export function cabinetView({ hingeX = 0, without = [] as string[] } = {}): Pick<ModelView, "steps" | "bodies"> {
  const keep = <T extends { name: string }>(list: T[]) => list.filter((x) => !without.includes(x.name));
  const hinges = (step: string, x: number): Edge[] => [
    { name: `${step}:hinge1`, from: [x, 0, 10], to: [x, 0, 30] },
    { name: `${step}:hinge2`, from: [x, 0, 60], to: [x, 0, 80] },
  ];
  const slides = (step: string): Face[] => [
    { name: `${step}:slideL`, point: [0, -20, 5], normal: [1, 0, 0] },
    { name: `${step}:slideR`, point: [0, 20, 5], normal: [1, 0, 0] },
  ];
  return view([body("b5", "f5", keep(slides("f5")), keep(hinges("f5", hingeX))), body("b1", "f1", [], keep(hinges("f1", 0))), body("b4", "f4", keep(slides("f4")), [])]);
}

const X: JointSide["x"] = { x: 1, y: 0, z: 0 };
const Y: JointSide["x"] = { x: 0, y: 1, z: 0 };
const edge = (path: string[], b: string, name: string): JointSide => ({ path, ref: { kind: "bodyEdge", edge: { body: b, edge: name } }, x: X });
const face = (path: string[], b: string, name: string): JointSide => ({ path, ref: { kind: "bodyFace", face: { body: b, face: name } }, x: Y });

export const HINGE_1: Joint = { id: "j30", name: "Scharnier oben", in: "root", kind: "revolute", a: edge([], "b5", "f5:hinge1"), b: edge(["i1"], "b1", "f1:hinge1"), moves: "b", values: [30] };
export const HINGE_2: Joint = { ...HINGE_1, id: "j31", name: "Scharnier unten", a: edge([], "b5", "f5:hinge2"), b: edge(["i1"], "b1", "f1:hinge2") };
export const SLIDE_L: Joint = { id: "j32", name: "Auszug links", in: "root", kind: "slider", a: face([], "b5", "f5:slideL"), b: face(["i5"], "b4", "f4:slideL"), moves: "b", values: [50] };
export const SLIDE_R: Joint = { ...SLIDE_L, id: "j33", name: "Auszug rechts", a: face([], "b5", "f5:slideR"), b: face(["i5"], "b4", "f4:slideR") };

/** The fixture base with the drawer placed, and these joints instead of the base's. */
export function cabinet(joints: readonly Joint[] = [HINGE_1, HINGE_2, SLIDE_L, SLIDE_R]): HalfCubeDocument {
  const base = jointBase();
  return withCurrentFormat({ ...base, occurrences: [...base.occurrences!, { id: "i5", component: "h4", in: "root" }], joints: [...joints] });
}

/** The turn about +Z by `degrees`, as a quaternion [x, y, z, w]. */
export const aboutZ = (degrees: number): [number, number, number, number] => [0, 0, Math.sin((degrees * Math.PI) / 360), Math.cos((degrees * Math.PI) / 360)];

/** A link whose assembly.solve answers the parts at the places `places` gives (by id; the asked place otherwise) and notes what was asked. Any other command throws. */
export function fakeAssemblyLink(places: (command: AssemblySolveCommand) => ReadonlyMap<string, { readonly move: Vec3; readonly turn: readonly [number, number, number, number] }> = () => new Map()): {
  link: Pick<EngineLink, "request">;
  asked: AssemblySolveCommand[];
} {
  const asked: AssemblySolveCommand[] = [];
  const request = (command: AssemblySolveCommand) => {
    if (command.type !== "assembly.solve") throw new Error(`no ${String((command as { type: string }).type)} here`);
    asked.push(command);
    const at = places(command);
    const message: AssemblyResult = {
      type: "assemblyResult",
      replyTo: 1,
      status: "solved",
      parts: command.parts.map((p) => {
        const to = at.get(p.id);
        const [x, y, z, w] = to?.turn ?? [0, 0, 0, 1];
        return { id: p.id, place: to ? { move: xyz(to.move), turn: { x, y, z, w } } : p.place, dof: p.fixed ? 0 : 1 };
      }),
      joints: command.joints.map((j) => ({ id: j.id, values: j.values, distance: 0, angle: 0 })),
      dof: 2,
      redundant: 10,
      conflicting: [],
      unreached: [],
      iterations: 1,
      timeMs: 0,
    };
    return { id: 1, reply: Promise.resolve({ message, payload: null }) };
  };
  return { link: { request: request as unknown as EngineLink["request"] }, asked };
}

/** A link that must not be asked anything. */
export const silentLink: Pick<EngineLink, "request"> = {
  request: () => {
    throw new Error("the engine was asked");
  },
};
