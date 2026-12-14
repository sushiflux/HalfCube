// One small valid document per step kind of the protocol: the box of document(rectangle(3)) (sketch f1, extrusion f2 making body b1) with
// the step of the kind after it (id f10), the way a kind starts its own tests from. A kind that makes bodies has them listed in the
// components (b2, and b3 for the copies of a pattern); a kind that reads or changes b1 says so in its fields.
import type { Feature, GeomRef, HalfCubeDocument, Quantity } from "../../../app/src/document/types.ts";
import { document, faceDisc, faceSketchDocument, mmQ, degQ, rectangle } from "../engine/cases.ts";

export const BASE_BODY = "b1";
export const NEW_BODY = "b2";
export const STEP = "f10";

const base = (): HalfCubeDocument => document(rectangle(3));

const withBodies = (doc: HalfCubeDocument, bodies: readonly string[]): HalfCubeDocument => {
  const root = doc.components[0]!;
  return {
    ...doc,
    components: [{ ...root, bodies: [...root.bodies, ...bodies.map((id, i) => ({ id, name: `Körper${i + 2}`, createdBy: STEP, visible: true }))] }],
  };
};

/** The base document with `step` appended and the bodies it makes (by id) listed. */
export function withStep(step: Feature, made: readonly string[] = []): HalfCubeDocument {
  const doc = withBodies(base(), made);
  return { ...doc, timeline: [...doc.timeline, step] };
}

const common = (type: Feature["type"]) => ({ id: STEP, name: `${type}1`, component: "root" }) as const;
const region = { sketch: "f1", region: "l1,l2,l3,l4" };
const newBody = { operation: "newBody", body: NEW_BODY } as const;
const origin = (plane: "xy" | "xz" | "yz") => ({ kind: "originPlane", plane }) as const;
const originPlane: GeomRef = { kind: "originPlane", plane: "xy" };
const xAxis: GeomRef = { kind: "originAxis", axis: "x" };
const bottomEdge: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const q = (v: number): Quantity => mmQ(v);

/** The base document with a second body b2, made by a box f9 before `step`, and `step` appended with the bodies it makes (by id) listed. */
export function withToolBody(step: Feature, made: readonly string[] = []): HalfCubeDocument {
  const doc = withBodies(base(), made);
  const root = doc.components[0]!;
  const box = { ...common("box"), id: "f9", name: "box9", type: "box", plane: origin("xy"), center: { x: 0, y: 0 }, width: q(10), depth: q(20), height: q(5), operation: "newBody", body: "b2" } as Feature;
  return {
    ...doc,
    components: [{ ...root, bodies: [...root.bodies, { id: "b2", name: "Körper2", createdBy: "f9", visible: true }] }],
    timeline: [...doc.timeline, box, step],
  };
}

/** An edge, a face and the corner of the base body b1 by persistent name (the end face of the extrusion f2 and its first line). */
export const EDGE = { body: BASE_BODY, edge: "f2:end:l1" } as const;
export const FACE = { body: BASE_BODY, face: "f2:end" } as const;
const SIDE_FACE = { body: BASE_BODY, face: "f2:side:l1" } as const;

export const KIND_SAMPLES = {
  sketch: () => faceSketchDocument(faceDisc()),
  extrude: base,
  revolve: () => withStep({ ...common("revolve"), type: "revolve", profiles: [region], axis: { kind: "originAxis", axis: "y" }, extent: "angle", angle: degQ(90), ...newBody }, [NEW_BODY]),
  sweep: () => withStep({ ...common("sweep"), type: "sweep", profiles: [region], path: [bottomEdge], orientation: "frenet", ...newBody }, [NEW_BODY]),
  loft: () =>
    withStep({ ...common("loft"), type: "loft", sections: [{ profile: region }, { point: { kind: "originPoint" } }], ruled: false, closed: false, guide: "none", ...newBody }, [NEW_BODY]),
  rib: () => withStep({ ...common("rib"), type: "rib", curves: [bottomEdge], thickness: q(2), side: "symmetric", direction: "normal", body: BASE_BODY }),
  web: () => withStep({ ...common("web"), type: "web", curves: [bottomEdge], thickness: q(2), side: "symmetric", direction: "normal", body: BASE_BODY }),
  emboss: () => withStep({ ...common("emboss"), type: "emboss", profiles: [region], faces: [{ body: BASE_BODY, face: "f2:end" }], depth: q(1), mode: "emboss" }),
  hole: () =>
    withStep({ ...common("hole"), type: "hole", placement: { kind: "points", points: [{ kind: "originPoint" }] }, holeType: "simple", diameter: q(5), throughAll: true, body: BASE_BODY }),
  thread: () =>
    withStep({ ...common("thread"), type: "thread", face: { body: BASE_BODY, face: "f2:end" }, standard: "ISO", size: "M6", pitch: q(1), fit: "6g", full: true, modelled: false, internal: false }),
  box: () => withStep({ ...common("box"), type: "box", plane: origin("xy"), center: { x: 0, y: 0 }, width: q(10), depth: q(20), height: q(5), ...newBody }, [NEW_BODY]),
  cylinder: () => withStep({ ...common("cylinder"), type: "cylinder", plane: origin("xy"), center: { x: 0, y: 0 }, diameter: q(10), height: q(5), ...newBody }, [NEW_BODY]),
  sphere: () => withStep({ ...common("sphere"), type: "sphere", plane: origin("xy"), center: { x: 0, y: 0 }, diameter: q(10), ...newBody }, [NEW_BODY]),
  torus: () => withStep({ ...common("torus"), type: "torus", plane: origin("xy"), center: { x: 0, y: 0 }, majorDiameter: q(30), minorDiameter: q(6), ...newBody }, [NEW_BODY]),
  coil: () =>
    withStep(
      {
        ...common("coil"),
        type: "coil",
        plane: origin("xy"),
        center: { x: 0, y: 0 },
        diameter: q(20),
        coilType: "revolutionsHeight",
        revolutions: { value: 4 },
        height: q(30),
        pitch: q(7.5),
        angle: degQ(0),
        section: "circular",
        sectionSize: q(2),
        ...newBody,
      },
      [NEW_BODY],
    ),
  pipe: () => withStep({ ...common("pipe"), type: "pipe", path: [bottomEdge], section: "circular", sectionSize: q(4), hollow: false, ...newBody }, [NEW_BODY]),
  pattern: () =>
    withStep(
      {
        ...common("pattern"),
        type: "pattern",
        source: "bodies",
        objects: [BASE_BODY],
        layout: "rectangular",
        direction1: xAxis,
        count1: { value: 3 },
        distribution: "spacing",
        spacing1: q(80),
        ...newBody,
      },
      [NEW_BODY, "b3"],
    ),
  mirror: () => withStep({ ...common("mirror"), type: "mirror", source: "bodies", objects: [BASE_BODY], plane: { kind: "originPlane", plane: "yz" }, ...newBody }, [NEW_BODY]),
  // The file itself is not part of the document: the step names it by its checksum.
  // The base step: the shape file is not part of the document either; the step names it and lists its bodies.
  cadImport: () => withStep({ ...common("cadImport"), type: "cadImport", checksum: "0".repeat(64), source: "step", bodies: [NEW_BODY] }, [NEW_BODY]),
  meshImport: () => withStep({ ...common("meshImport"), type: "meshImport", checksum: "0".repeat(64), format: "stl", unit: "mm", placement: { x: q(0), y: q(0), z: q(0) }, body: NEW_BODY }, [NEW_BODY]),
  thicken: () => withStep({ ...common("thicken"), type: "thicken", faces: [{ body: BASE_BODY, face: "f2:end" }], thickness: q(1), side: "outside", ...newBody }, [NEW_BODY]),
  constructionPlane: () => withStep({ ...common("constructionPlane"), type: "constructionPlane", visible: true, definition: { kind: "offset", plane: originPlane, distance: q(5) } }),
  constructionAxis: () => withStep({ ...common("constructionAxis"), type: "constructionAxis", visible: true, definition: { kind: "edge", edge: { body: BASE_BODY, edge: "f2:end:l1" } } }),
  constructionPoint: () => withStep({ ...common("constructionPoint"), type: "constructionPoint", visible: true, definition: { kind: "vertex", vertex: { body: BASE_BODY, vertex: "f2:end:p1" } } }),
  coordinateSystem: () =>
    withStep({ ...common("coordinateSystem"), type: "coordinateSystem", visible: true, definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis, second: "z", secondAxis: { kind: "originAxis", axis: "z" } } }),
  // The curve where the top face of b1 meets the xz plane (its front edge).
  curve3d: () =>
    withStep({ ...common("curve3d"), type: "curve3d", visible: true, definition: { kind: "intersection", first: { kind: "bodyFace", face: FACE }, second: { kind: "originPlane", plane: "xz" } } }),
  fillet: () => withStep({ ...common("fillet"), type: "fillet", sets: [{ edges: [EDGE], radius: q(1) }] }),
  chamfer: () => withStep({ ...common("chamfer"), type: "chamfer", sets: [{ edges: [EDGE], kind: "equal", distance: q(1) }] }),
  shell: () => withStep({ ...common("shell"), type: "shell", body: BASE_BODY, openFaces: [FACE], thickness: q(1), side: "inside" }),
  draft: () => withStep({ ...common("draft"), type: "draft", faces: [SIDE_FACE], pull: originPlane, angle: degQ(5), neutral: originPlane }),
  scale: () => withStep({ ...common("scale"), type: "scale", bodies: [BASE_BODY], point: { kind: "originPoint" }, factor: { value: 2 } }),
  combine: () => withToolBody({ ...common("combine"), type: "combine", target: BASE_BODY, tools: ["b2"], operation: "join", keepTools: false }),
  offsetFace: () => withStep({ ...common("offsetFace"), type: "offsetFace", faces: [FACE], distance: q(2), tool: "offsetFace" }),
  replaceFace: () => withStep({ ...common("replaceFace"), type: "replaceFace", faces: [FACE], target: originPlane }),
  splitFace: () => withStep({ ...common("splitFace"), type: "splitFace", faces: [FACE], tool: { kind: "plane", plane: { kind: "originPlane", plane: "xz" } } }),
  // The pieces beyond the first are bodies the components list as created by the step: b2 here.
  splitBody: () => withStep({ ...common("splitBody"), type: "splitBody", body: BASE_BODY, tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "xz" } }], extendTool: false }, [NEW_BODY]),
  splitSilhouette: () => withStep({ ...common("splitSilhouette"), type: "splitSilhouette", faces: [SIDE_FACE], direction: originPlane }),
  move: () => withStep({ ...common("move"), type: "move", objects: [BASE_BODY], transform: { kind: "translate", vector: { x: q(10), y: q(0), z: q(0) } }, copy: false }),
  align: () => withStep({ ...common("align"), type: "align", objects: [BASE_BODY], from: originPlane, to: { kind: "originPlane", plane: "xz" }, flip: false, copy: false }),
  remove: () => withStep({ ...common("remove"), type: "remove", bodies: [BASE_BODY] }),
} as const satisfies Readonly<Record<Feature["type"], () => HalfCubeDocument>>;

/** The step of the kind in its sample document (the sketch and the extrusion are in every sample; the step of the kind is the last of the extra ones). */
export function sampleStep<T extends Feature["type"]>(type: T): Extract<Feature, { type: T }> {
  const doc = KIND_SAMPLES[type]();
  const step = [...doc.timeline].reverse().find((f) => f.type === type);
  if (!step) throw new Error(`The sample of "${type}" has no such step.`);
  return step as Extract<Feature, { type: T }>;
}
