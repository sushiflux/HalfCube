// The rules of the step kinds (document/kinds/) are the app's twin of the engine's own checks of a step. This holds the two to each other on
// the real engine (release build): every sample document of a kind (tests/fixtures/kinds/samples.ts) is taken by the engine, and a document
// that the app refuses for a step of the wrong shape (a body that no step makes, an empty list, a kind of reference that can never serve the
// field, two ways to say one thing) is refused by the engine too, with the path of the same step. What only the numbers decide (a width of 0,
// a length beyond the limit) is the engine's answer for the step and not a refusal of the document, so it is not part of this table. Skipped,
// with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { documentProblems } from "../../../app/src/document/validate.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { KIND_SAMPLES, sampleStep } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const profile = { sketch: "f1", region: "l1,l2,l3,l4" };

/** A second sketch f8 (a circle, whose ids are none of the first sketch's) on the same plane, so a step can refer to two real sketches. */
const secondSketch = (first: Feature): Feature =>
  ({ ...first, id: "f8", name: "Skizze8", sketch: { points: [{ id: "q1", x: 0, y: 0 }], lines: [], circles: [{ id: "c8", center: "q1", radius: 5, construction: false }], constraints: [] } }) as Feature;

/** A second sketch f8 before the step under test, so a step can refer to two real sketches. */
const withSecondSketch = (doc: HalfCubeDocument): HalfCubeDocument => ({ ...doc, timeline: [doc.timeline[0]!, secondSketch(doc.timeline[0]!), ...doc.timeline.slice(1)] });

/** A second body b2 made by a second extrusion f9 of the sketch f8 before the step under test, so a step can refer to two real bodies. */
const withSecondBody = (doc: HalfCubeDocument): HalfCubeDocument => {
  const [sketch, extrude, ...rest] = doc.timeline;
  const copy = { ...extrude, id: "f9", name: "Extrusion9", profile: { sketch: "f8", region: "c8" }, body: "b2" } as Feature;
  const root = doc.components[0]!;
  return {
    ...doc,
    components: [{ ...root, bodies: [...root.bodies, { id: "b2", name: "Körper2", createdBy: "f9", visible: true }] }],
    timeline: [sketch!, secondSketch(sketch!), extrude!, copy, ...rest],
  };
};

/** The remove step moved in front of the extrusion of the second body, so that a body only a later step makes is named too early. */
const removeBeforeSecondBody = (doc: HalfCubeDocument): HalfCubeDocument => {
  const made = withSecondBody(doc);
  const step = made.timeline.find((f) => f.type === "remove")!;
  const rest = made.timeline.filter((f) => f !== step);
  const at = rest.findIndex((f) => f.id === "f9");
  return { ...made, timeline: [...rest.slice(0, at), step, ...rest.slice(at)] };
};

/** How the sample document is prepared first for a row, by its "what is wrong": a second sketch or body the step can refer to, so the refusal is for the rule and not for a reference that is none. */
const PREPARE: Readonly<Record<string, (doc: HalfCubeDocument) => HalfCubeDocument>> = {
  "regions of two sketches": withSecondSketch,
  "faces of two bodies": withSecondBody,
  "edges of two bodies": withSecondBody,
  "an open face of another body": withSecondBody,
  "a body that only a later step makes": removeBeforeSecondBody,
};

const edge = { body: "b1", edge: "f2:end:l1" };
const face = { body: "b1", face: "f2:end" };
const along = { kind: "curves", sketch: "f1", curves: ["l1"], project: "along" };

/** [kind, what is wrong, the fields of the step that make it wrong]. */
const WRONG: readonly (readonly [Feature["type"], string, Record<string, unknown>])[] = [
  ["hole", "a body no step makes", { body: "b9" }],
  ["emboss", "a face of a body no step makes", { faces: [{ body: "b9", face: "f2:end" }] }],
  ["revolve", "a profile of a sketch that is none", { profiles: [{ sketch: "f9", region: "r" }] }],
  ["revolve", "no profile", { profiles: [] }],
  ["thicken", "no face", { faces: [] }],
  ["mirror", "no object", { objects: [] }],
  ["revolve", "a plane as the axis", { axis: { kind: "originPlane", plane: "xy" } }],
  ["mirror", "an axis as the plane", { plane: { kind: "originAxis", axis: "x" } }],
  ["mirror", "a construction plane that does not exist", { plane: { kind: "construction", step: "f99" } }],
  ["mirror", "a sketch as the construction plane", { plane: { kind: "construction", step: "f1" } }],
  ["revolve", "a sketch curve the sketch does not have", { axis: { kind: "sketchCurve", sketch: "f1", curve: "l99" } }],
  ["hole", "neither depth nor throughAll", { throughAll: undefined }],
  ["hole", "both depth and throughAll", { depth: { value: 3, unit: "mm" } }],
  ["pipe", "hollow without a wall", { hollow: true }],
  ["loft", "the guide rails without rails", { guide: "rails" }],
  ["loft", "one section", { sections: [{ profile }] }],
  ["loft", "a section that is a profile and a point", { sections: [{ profile, point: { kind: "originPoint" } }, { point: { kind: "originPoint" } }] }],
  ["loft", "a point section in the middle", { sections: [{ profile }, { point: { kind: "originPoint" } }, { profile }] }],
  ["loft", "a start point on a point section", { sections: [{ profile }, { point: { kind: "originPoint" }, start: { kind: "originPoint" } }] }],
  ["loft", "only point sections", { sections: [{ point: { kind: "originPoint" } }, { point: { kind: "originPoint" } }] }],
  ["loft", "closed with two sections", { closed: true }],
  ["loft", "the guide rails with no rail", { guide: "rails", rails: [] }],
  ["constructionPlane", "two points for a plane through points", { definition: { kind: "threePoints", points: [{ kind: "originPoint" }, { kind: "originPoint" }] } }],
  ["constructionAxis", "a plane as the second point of an axis", { definition: { kind: "twoPoints", point1: { kind: "originPoint" }, point2: { kind: "originPlane", plane: "xy" } } }],
  ["constructionPoint", "a corner of a body no step makes", { definition: { kind: "vertex", vertex: { body: "b9", vertex: "f2:end:p1" } } }],
  // Block 6: the new definitions and the coordinate system (checked by the engine before they are built).
  ["constructionPlane", "a tangent face of a body no step makes", { definition: { kind: "tangent", face: { body: "b9", face: "f2:end" }, point: { kind: "originPoint" } } }],
  ["constructionPlane", "a plane as the curve of a plane perpendicular to it", { definition: { kind: "normalToCurve", curve: { kind: "originPlane", plane: "xy" }, point: { kind: "originPoint" } } }],
  ["constructionPlane", "a point as a line of a plane through two lines", { definition: { kind: "twoLines", line1: { kind: "originAxis", axis: "x" }, line2: { kind: "originPoint" } } }],
  ["constructionPlane", "an angle in mm for a tangent plane at an angle", {
    definition: { kind: "tangentAngle", face: { body: "b1", face: "f2:end" }, plane: { kind: "originPlane", plane: "xz" }, angle: { value: 30, unit: "mm" } },
  }],
  ["constructionAxis", "a point as a plane of an axis where planes cross", { definition: { kind: "twoPlanes", plane1: { kind: "originPlane", plane: "xy" }, plane2: { kind: "originPoint" } } }],
  ["constructionAxis", "a coordinate system that does not exist", { definition: { kind: "twoPoints", point1: { kind: "originPoint" }, point2: { kind: "coordinateSystem", step: "f99", part: "origin" } } }],
  ["constructionPoint", "two planes for a point where three meet", { definition: { kind: "threePlanes", planes: [{ kind: "originPlane", plane: "xy" }, { kind: "originPlane", plane: "yz" }] } }],
  ["constructionPoint", "an axis as the plane a curve crosses", { definition: { kind: "curvePlane", curve: { kind: "originAxis", axis: "x" }, plane: { kind: "originAxis", axis: "z" } } }],
  ["constructionPoint", "a plane as the point a point lies at", { definition: { kind: "at", point: { kind: "originPlane", plane: "xy" } } }],
  ["coordinateSystem", "a plane as the x axis", {
    definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis: { kind: "originPlane", plane: "xy" }, second: "z", secondAxis: { kind: "originAxis", axis: "z" } },
  }],
  ["coordinateSystem", "an axis as a point of three points", { definition: { kind: "threePoints", origin: { kind: "originPoint" }, xPoint: { kind: "originAxis", axis: "x" }, planePoint: { kind: "originPoint" } } }],
  ["box", "a body no component lists", { body: "b7" }],
  ["box", "moreTargets for a new body", { moreTargets: ["b1"] }],
  ["box", "a cut target no step makes", { operation: "cut", body: "b1", moreTargets: ["b9"] }],
  ["box", "a cut target named twice", { operation: "cut", body: "b1", moreTargets: ["b1"] }],
  ["box", "a join with more targets", { operation: "join", body: "b1", moreTargets: ["b1"] }],
  ["box", "a face of a body no step makes as the plane", { plane: { kind: "bodyFace", face: { body: "b9", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } } }],
  ["pattern", "an object no step makes", { objects: ["b9"] }],
  ["pattern", "an object named twice", { objects: ["b1", "b1"] }],
  ["thread", "the whole face and a length", { full: true, length: { value: 5, unit: "mm" } }],
  ["thread", "an empty size", { size: "" }],
  ["emboss", "regions of two sketches", { profiles: [profile, { sketch: "f8", region: "c8" }] }],
  ["emboss", "faces of two bodies", { faces: [{ body: "b1", face: "f2:end" }, { body: "b2", face: "f9:end" }] }],
  ["emboss", "the same face twice", { faces: [{ body: "b1", face: "f2:end" }, { body: "b1", face: "f2:end" }] }],
  ["revolve", "the same region twice", { profiles: [profile, profile] }],
  ["sweep", "the same region twice", { profiles: [profile, profile] }],
  ["emboss", "the same region twice", { profiles: [profile, profile] }],
  // A rib and a web take a projected curve (they read their curves from the solved sketch); see "takes a projected curve" below.
  ["sweep", "a projected curve as the path", { path: [{ kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" }] }],
  ["pipe", "a projected curve as the path", { path: [{ kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" }] }],
  ["revolve", "a sketch axis as the axis", { axis: { kind: "sketchCurve", sketch: "f1", curve: "@axisU" } }],
  ["hole", "a projected point", { placement: { kind: "points", points: [{ kind: "sketchPoint", sketch: "f1", point: "@vertex:b1/f2:end:p1" }] } }],
  // The 14 kinds that change bodies.
  ["fillet", "no set", { sets: [] }],
  ["fillet", "a set with no edge", { sets: [{ edges: [], radius: { value: 1, unit: "mm" } }] }],
  ["fillet", "an edge of a body no step makes", { sets: [{ edges: [{ body: "b9", edge: "f2:end:l1" }], radius: { value: 1, unit: "mm" } }] }],
  ["fillet", "an edge in two sets", { sets: [{ edges: [edge], radius: { value: 1, unit: "mm" } }, { edges: [edge], radius: { value: 2, unit: "mm" } }] }],
  ["fillet", "edges of two bodies", { sets: [{ edges: [edge, { body: "b2", edge: "f9:end:l1" }], radius: { value: 1, unit: "mm" } }] }],
  ["fillet", "a radius in degrees", { sets: [{ edges: [edge], radius: { value: 1, unit: "deg" } }] }],
  ["fillet", "a radius by no points", { sets: [{ edges: [edge], radius: { value: 1, unit: "mm" }, variable: { kind: "points", points: [] } }] }],
  ["fillet", "points that are not in order", { sets: [{ edges: [edge], radius: { value: 1, unit: "mm" }, variable: { kind: "points", points: [{ at: 0.5, radius: { value: 2, unit: "mm" } }, { at: 0.5, radius: { value: 3, unit: "mm" } }] } }] }],
  ["fillet", "a radius of 0", { sets: [{ edges: [edge], radius: { value: 0, unit: "mm" } }] }],
  ["fillet", "a radius below the smallest", { sets: [{ edges: [edge], radius: { value: 0.0005, unit: "mm" } }] }],
  ["fillet", "an end radius below the smallest", { sets: [{ edges: [edge], radius: { value: 1, unit: "mm" }, variable: { kind: "linear", end: { value: 0.0005, unit: "mm" } } }] }],
  ["fillet", "a point radius of 0", { sets: [{ edges: [edge], radius: { value: 1, unit: "mm" }, variable: { kind: "points", points: [{ at: 0.5, radius: { value: 0, unit: "mm" } }] } }] }],
  ["chamfer", "no set", { sets: [] }],
  ["chamfer", "two distances without the second", { sets: [{ edges: [edge], kind: "twoDistances", distance: { value: 1, unit: "mm" } }] }],
  ["chamfer", "a second distance on an equal chamfer", { sets: [{ edges: [edge], kind: "equal", distance: { value: 1, unit: "mm" }, distance2: { value: 2, unit: "mm" } }] }],
  ["chamfer", "a distance and an angle without the angle", { sets: [{ edges: [edge], kind: "distanceAngle", distance: { value: 1, unit: "mm" } }] }],
  ["chamfer", "an angle in mm", { sets: [{ edges: [edge], kind: "distanceAngle", distance: { value: 1, unit: "mm" }, angle: { value: 30, unit: "mm" } }] }],
  ["chamfer", "a set with no edge", { sets: [{ edges: [], kind: "equal", distance: { value: 1, unit: "mm" } }] }],
  ["chamfer", "an edge of a body no step makes", { sets: [{ edges: [{ body: "b9", edge: "f2:end:l1" }], kind: "equal", distance: { value: 1, unit: "mm" } }] }],
  ["chamfer", "an edge in two sets", { sets: [{ edges: [edge], kind: "equal", distance: { value: 1, unit: "mm" } }, { edges: [edge], kind: "equal", distance: { value: 2, unit: "mm" } }] }],
  ["chamfer", "edges of two bodies", { sets: [{ edges: [edge, { body: "b2", edge: "f9:end:l1" }], kind: "equal", distance: { value: 1, unit: "mm" } }] }],
  ["chamfer", "a distance in degrees", { sets: [{ edges: [edge], kind: "equal", distance: { value: 1, unit: "deg" } }] }],
  ["chamfer", "a distance of 0", { sets: [{ edges: [edge], kind: "equal", distance: { value: 0, unit: "mm" } }] }],
  ["chamfer", "a flip on an equal chamfer", { sets: [{ edges: [edge], kind: "equal", distance: { value: 1, unit: "mm" }, flip: true }] }],
  ["chamfer", "an angle of 0", { sets: [{ edges: [edge], kind: "distanceAngle", distance: { value: 1, unit: "mm" }, angle: { value: 0, unit: "deg" } }] }],
  ["chamfer", "an angle of 90 degrees", { sets: [{ edges: [edge], kind: "distanceAngle", distance: { value: 1, unit: "mm" }, angle: { value: 90, unit: "deg" } }] }],
  ["shell", "a body no step makes", { body: "b9", openFaces: [] }],
  ["shell", "an open face of another body", { openFaces: [{ body: "b2", face: "f9:end" }] }],
  ["shell", "an open face named twice", { openFaces: [face, face] }],
  ["shell", "a thickness in degrees", { thickness: { value: 1, unit: "deg" } }],
  ["shell", "a wall thinner than the kernel builds", { thickness: { value: 0.0005, unit: "mm" } }],
  ["draft", "no face", { faces: [] }],
  ["draft", "faces of two bodies", { faces: [{ body: "b1", face: "f2:side:l1" }, { body: "b2", face: "f9:end" }] }],
  ["draft", "a point as the pull direction", { pull: { kind: "originPoint" } }],
  ["draft", "an axis as the neutral plane", { neutral: { kind: "originAxis", axis: "x" } }],
  ["draft", "an angle in mm", { angle: { value: 5, unit: "mm" } }],
  ["draft", "an angle of 0", { angle: { value: 0, unit: "deg" } }],
  ["draft", "an angle of 90 degrees", { angle: { value: 90, unit: "deg" } }],
  ["draft", "an angle of -95 degrees", { angle: { value: -95, unit: "deg" } }],
  ["draft", "a second angle in mm", { twoSided: { angle2: { value: 5, unit: "mm" } } }],
  ["draft", "a second angle of 90 degrees", { twoSided: { angle2: { value: 90, unit: "deg" } } }],
  ["scale", "no body", { bodies: [] }],
  ["scale", "a body no step makes", { bodies: ["b9"] }],
  ["scale", "a body named twice", { bodies: ["b1", "b1"] }],
  ["scale", "a plane as the point", { point: { kind: "originPlane", plane: "xy" } }],
  ["scale", "both factor and factors", { factors: { x: { value: 1 }, y: { value: 1 }, z: { value: 1 } } }],
  ["scale", "neither factor nor factors", { factor: undefined }],
  ["scale", "a factor of zero", { factor: { value: 0 } }],
  ["scale", "a factor below the smallest", { factor: { value: 1e-7 } }],
  ["scale", "a factor below the smallest on one axis", { factor: undefined, factors: { x: { value: 1 }, y: { value: 1e-7 }, z: { value: 1 } } }],
  ["scale", "a negative factor on one axis", { factor: undefined, factors: { x: { value: 1 }, y: { value: 1 }, z: { value: -2 } } }],
  ["combine", "the target as a tool", { tools: ["b1"] }],
  ["combine", "no tool", { tools: [] }],
  ["combine", "a tool no step makes", { tools: ["b9"] }],
  ["combine", "a tool named twice", { tools: ["b2", "b2"] }],
  ["combine", "a target no step makes", { target: "b9" }],
  ["offsetFace", "no face", { faces: [] }],
  ["offsetFace", "faces of two bodies", { faces: [face, { body: "b2", face: "f9:end" }] }],
  ["offsetFace", "a distance in degrees", { distance: { value: 2, unit: "deg" } }],
  ["offsetFace", "the same face twice", { faces: [face, face] }],
  ["offsetFace", "a face of a body no step makes", { faces: [{ body: "b9", face: "f2:end" }] }],
  ["replaceFace", "no face", { faces: [] }],
  ["replaceFace", "an axis as the target", { target: { kind: "originAxis", axis: "x" } }],
  ["replaceFace", "faces of two bodies", { faces: [face, { body: "b2", face: "f9:end" }] }],
  ["replaceFace", "the same face twice", { faces: [face, face] }],
  ["replaceFace", "a face of a body no step makes as the target", { target: { kind: "bodyFace", face: { body: "b9", face: "f2:end" } } }],
  ["splitFace", "no face", { faces: [] }],
  ["splitFace", "a body as the tool", { tool: { kind: "body", body: "b1" } }],
  ["splitFace", "an axis as the tool plane", { tool: { kind: "plane", plane: { kind: "originAxis", axis: "x" } } }],
  ["splitFace", "curves of a sketch that is none", { tool: { kind: "curves", sketch: "f9", curves: ["l1"], project: "normal" } }],
  ["splitFace", "curves with no curve", { tool: { kind: "curves", sketch: "f1", curves: [], project: "normal" } }],
  ["splitFace", "curves along a direction without one", { tool: along }],
  ["splitFace", "a direction on curves that are not projected along it", { tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "normal", direction: { kind: "originAxis", axis: "z" } } }],
  ["splitBody", "no tool", { tools: [] }],
  ["splitBody", "the body as its own tool", { tools: [{ kind: "body", body: "b1" }] }],
  ["splitBody", "curves as the tool", { tools: [{ kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" }] }],
  ["splitBody", "a body no step makes", { body: "b9" }],
  ["splitSilhouette", "both faces and body", { body: "b1" }],
  ["splitSilhouette", "neither faces nor body", { faces: undefined }],
  ["splitSilhouette", "a point as the direction", { direction: { kind: "originPoint" } }],
  ["move", "no object", { objects: [] }],
  ["move", "an object named twice", { objects: ["b1", "b1"] }],
  ["move", "an object no step makes", { objects: ["b9"] }],
  ["move", "a free move with too few numbers", { transform: { kind: "free", matrix: [1, 0, 0] } }],
  ["move", "a vector in degrees", { transform: { kind: "translate", vector: { x: { value: 1, unit: "deg" }, y: { value: 0, unit: "mm" }, z: { value: 0, unit: "mm" } } } }],
  ["move", "a plane as the axis", { transform: { kind: "rotate", axis: { kind: "originPlane", plane: "xy" }, angle: { value: 90, unit: "deg" } } }],
  ["move", "an axis as the point", { transform: { kind: "pointToPoint", from: { kind: "originAxis", axis: "x" }, to: { kind: "originPoint" } } }],
  ["move", "a free move whose matrix is no rigid motion", { transform: { kind: "free", matrix: [2, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] } }],
  ["move", "a free move that mirrors", { transform: { kind: "free", matrix: [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0] } }],
  ["move", "a copy whose bodies the components do not list", { copy: true }],
  ["align", "no object", { objects: [] }],
  ["align", "an object named twice", { objects: ["b1", "b1"] }],
  ["align", "a plane on a point", { from: { kind: "originPlane", plane: "xy" }, to: { kind: "originPoint" } }],
  ["align", "an axis on a plane", { from: { kind: "originAxis", axis: "x" }, to: { kind: "originPlane", plane: "xy" } }],
  ["align", "a copy whose bodies the components do not list", { copy: true }],
  ["remove", "no body", { bodies: [] }],
  ["remove", "a body no step makes", { bodies: ["b9"] }],
  ["remove", "a body named twice", { bodies: ["b1", "b1"] }],
  ["remove", "a body that only a later step makes", { bodies: ["b2"] }],
];

describeUnless(skipUnlessNativeRelease, "the rules of the step kinds against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = (document: unknown) => engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply;

  it.each(Object.keys(KIND_SAMPLES))("takes the sample document of %s, which the app takes too", async (type) => {
    const doc = KIND_SAMPLES[type as Feature["type"]]();
    expect(documentProblems(doc)).toEqual([]);
    const reply = await sync(doc);
    expect(reply.message.type).toBe("modelResult");
  });

  it.each(WRONG)("refuses %s with %s, as the app does, naming the same step", async (type, what, change) => {
    const prepare = PREPARE[what];
    const doc = prepare ? prepare(KIND_SAMPLES[type]()) : KIND_SAMPLES[type]();
    const id = sampleStep(type).id;
    // The prepared document itself is a good one: the refusal below is for the change and nothing else.
    expect(documentProblems(doc)).toEqual([]);
    const broken = { ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, ...change } : f)) };
    const problems = documentProblems(broken);
    expect(problems.length).toBeGreaterThan(0);
    // The engine's refusal is a command error that names the path of the step; the app's first problem names the same step.
    await expect(sync(broken)).rejects.toThrow(`document.timeline[${doc.timeline.findIndex((f) => f.id === id)}`);
    expect(problems[0]).toContain(`(${id})`);
  });

  it.each(["rib", "web"] as const)("takes a projected curve for a curve of a %s, as the app does; the rebuild says the sketch projects none", async (type) => {
    const doc = KIND_SAMPLES[type]();
    const id = sampleStep(type).id;
    const changed = { ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, curves: [{ kind: "sketchCurve", sketch: "f1", curve: "@edge:b1/f2:end:l1" }] } : f)) };
    expect(documentProblems(changed as never)).toEqual([]);
    const reply = await sync(changed);
    expect(reply.message.type).toBe("modelResult");
    const status = (reply.message as unknown as { steps: { featureId: string; problem?: { code: string; reason?: string } }[] }).steps.find((x) => x.featureId === id);
    expect(status?.problem).toMatchObject({ code: "reference_unsuitable", reason: "projected_curve_gone" });
  });

  it("sent and received nothing that breaks the schema of the protocol", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
