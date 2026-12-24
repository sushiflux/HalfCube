// The rules of the 14 step kinds ("Körper ändern": fillet, chamfer, shell, draft, scale, combine, offsetFace, replaceFace, splitFace, splitBody,
// splitSilhouette, move, align, remove): what each refers to, which bodies it makes, changes and ends, what the document check holds against it, and the
// sign rules of its numbers. They are the twins of the engine's checks (engine/src/features/<kind>.cpp, modify_body.cpp), so a document that fails here is
// refused when it is opened and an edit never sends it; the engine's own answer to the same documents is in tests/unit/engine/kind-rules-contract.test.ts.
import { describe, expect, it } from "vitest";
import { bodiesBefore, bodiesEndedBy, bodiesMadeBy, bodiesUsedBy, changedBodies, fieldSign, makesBody, stepNeeds, usedBodies } from "../../../app/src/document/index.ts";
import { alignWant, geomRefFits } from "../../../app/src/document/kinds/geom-ref.ts";
import type { StepCheck } from "../../../app/src/document/kinds/types.ts";
import { MOVE_MATRIX_SIZE } from "../../../app/src/document/kinds/move.ts";
import type { Feature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { degQ, mmQ } from "../../fixtures/engine/cases.ts";
import { BASE_BODY, EDGE, FACE, KIND_SAMPLES, NEW_BODY, sampleStep, withStep, withToolBody } from "../../fixtures/kinds/samples.ts";

/** The sample document of a kind with the fields of its step changed; the problems of the whole document. */
const problemsWith = (type: Feature["type"], fields: Record<string, unknown>, prepare: (doc: HalfCubeDocument) => HalfCubeDocument = (doc) => doc): string[] => {
  const doc = prepare(KIND_SAMPLES[type]());
  const id = sampleStep(type).id;
  return documentProblems({ ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, ...fields } : f)) });
};

/** The sample document with a second body b2, made by the box f9 (the document of the combine sample). */
const withSecondBody = (doc: HalfCubeDocument): HalfCubeDocument => {
  const [sketch, extrude, ...rest] = doc.timeline;
  const box = KIND_SAMPLES.combine().timeline.find((f) => f.id === "f9")!;
  const root = doc.components[0]!;
  return {
    ...doc,
    components: [{ ...root, bodies: [...root.bodies, { id: "b2", name: "Körper2", createdBy: "f9", visible: true }] }],
    timeline: [sketch!, extrude!, box, ...rest],
  };
};

const joined = (problems: string[]): string => problems.join("\n");

describe("the sample documents", () => {
  it("pass the document check, each with a step of its own kind", () => {
    for (const type of ["fillet", "chamfer", "shell", "draft", "scale", "combine", "offsetFace", "replaceFace", "splitFace", "splitBody", "splitSilhouette", "move", "align", "remove"] as const) {
      expect([type, documentProblems(KIND_SAMPLES[type]())]).toEqual([type, []]);
      expect(sampleStep(type).type).toBe(type);
    }
  });
});

describe("fillet and chamfer", () => {
  const fillet = sampleStep("fillet");
  const chamfer = sampleStep("chamfer");

  it("change the body of their edges, make none, and need the step that made the body and named the edge", () => {
    for (const step of [fillet, chamfer]) {
      expect([step.type, changedBodies(step), makesBody(step), bodiesEndedBy(step)]).toEqual([step.type, [BASE_BODY], false, []]);
      expect(stepNeeds(step, KIND_SAMPLES[step.type]())).toEqual(["f2"]);
    }
  });

  it("take several sets, each with its own radius, a radius that changes along the chain, and edges of the same body", () => {
    const second = { body: BASE_BODY, edge: "f2:end:l2" };
    expect(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1) }, { edges: [second], radius: mmQ(2), variable: { kind: "linear", end: mmQ(3) } }] })).toEqual([]);
    expect(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1), variable: { kind: "points", points: [{ at: 0.25, radius: mmQ(2) }, { at: 0.75, radius: mmQ(3) }] } }] })).toEqual([]);
    expect(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "twoDistances", distance: mmQ(1), distance2: mmQ(2), flip: true }, { edges: [second], kind: "distanceAngle", distance: mmQ(1), angle: degQ(30) }] })).toEqual([]);
  });

  it("ask for at least one set and at least one edge in each, each of a body an earlier step makes", () => {
    expect(joined(problemsWith("fillet", { sets: [] }))).toContain("document.timeline[2].sets (f10) is empty");
    expect(joined(problemsWith("fillet", { sets: [{ edges: [], radius: mmQ(1) }] }))).toContain("document.timeline[2].sets[0].edges (f10) is empty");
    expect(joined(problemsWith("fillet", { sets: [{ edges: [{ body: "b9", edge: "f2:end:l1" }], radius: mmQ(1) }] }))).toContain("sets[0].edges[0].body (f10) names the body \"b9\"");
    expect(joined(problemsWith("chamfer", { sets: [] }))).toContain("sets (f10) is empty");
  });

  it("refuse an edge in two sets, edges of two bodies, and the same edge twice in one set, each with its path", () => {
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1) }, { edges: [EDGE], radius: mmQ(2) }] }))).toContain("sets[1].edges (f10) names the edge \"f2:end:l1\" that another set names");
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE, EDGE], radius: mmQ(1) }] }))).toContain("sets[0].edges[1] (f10) names \"f2:end:l1\" of body b1 a second time");
    const two = problemsWith("chamfer", { sets: [{ edges: [EDGE, { body: "b2", edge: "f9:end:l1" }], kind: "equal", distance: mmQ(1) }] }, withSecondBody);
    expect(joined(two)).toContain("sets[0].edges[1].body (f10) is \"b2\", but the step changes body \"b1\"");
  });

  it("refuse a radius or a distance in degrees, and an angle in mm", () => {
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: degQ(1) }] }))).toContain("sets[0].radius (f10) is a length and needs the unit mm");
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1), variable: { kind: "linear", end: degQ(1) } }] }))).toContain("sets[0].variable.end (f10)");
    expect(joined(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "distanceAngle", distance: mmQ(1), angle: mmQ(30) }] }))).toContain("sets[0].angle (f10) is an angle and needs the unit deg");
  });

  it("refuse a radius by no point and by points that do not go along the chain in order", () => {
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1), variable: { kind: "points", points: [] } }] }))).toContain("sets[0].variable.points (f10) is empty");
    const unordered = { kind: "points", points: [{ at: 0.5, radius: mmQ(2) }, { at: 0.5, radius: mmQ(3) }] };
    expect(joined(problemsWith("fillet", { sets: [{ edges: [EDGE], radius: mmQ(1), variable: unordered }] }))).toContain("sets[0].variable.points[1].at (f10) is not after the point before it");
  });

  it("give each chamfer kind exactly its own values", () => {
    expect(joined(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "twoDistances", distance: mmQ(1) }] }))).toContain("sets[0].distance2 (f10) is missing");
    expect(joined(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "equal", distance: mmQ(1), distance2: mmQ(2) }] }))).toContain("sets[0].distance2 (f10) is only allowed with the kind twoDistances");
    expect(joined(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "distanceAngle", distance: mmQ(1) }] }))).toContain("sets[0].angle (f10) is missing");
    expect(joined(problemsWith("chamfer", { sets: [{ edges: [EDGE], kind: "equal", distance: mmQ(1), angle: degQ(30) }] }))).toContain("sets[0].angle (f10) is only allowed with the kind distanceAngle");
  });

  it("bind the values of every set by the sign rules of the kind: radii and distances above 0, an angle above 0", () => {
    expect(fieldSign("fillet", ["sets", "0", "radius"])).toBe("positive");
    expect(fieldSign("fillet", ["sets", "3", "radius"])).toBe("positive");
    expect(fieldSign("fillet", ["sets", "1", "variable", "end"])).toBe("positive");
    expect(fieldSign("fillet", ["sets", "1", "variable", "points", "2", "radius"])).toBe("positive");
    expect(fieldSign("chamfer", ["sets", "0", "distance"])).toBe("positive");
    expect(fieldSign("chamfer", ["sets", "2", "distance2"])).toBe("positive");
    expect(fieldSign("chamfer", ["sets", "0", "angle"])).toBe("positive");
    // A path through a list of another kind, or a field with no rule, has none.
    expect(fieldSign("fillet", ["sets", "0", "variable", "points", "2", "at"])).toBeUndefined();
    expect(fieldSign("fillet", ["sets", "0", "edges"])).toBeUndefined();
  });
});

describe("shell, draft and offset face", () => {
  it("change the body they work on and name it once: the body of the shell, the body of the faces", () => {
    expect(bodiesUsedBy(sampleStep("shell"))).toEqual([{ body: BASE_BODY, change: true }]);
    expect(bodiesUsedBy(sampleStep("draft"))).toEqual([{ body: BASE_BODY, change: true }]);
    expect(bodiesUsedBy(sampleStep("offsetFace"))).toEqual([{ body: BASE_BODY, change: true }]);
    for (const type of ["shell", "draft", "offsetFace"] as const) expect([type, makesBody(sampleStep(type)), bodiesMadeBy(sampleStep(type), KIND_SAMPLES[type]())]).toEqual([type, false, []]);
  });

  it("shell takes no open face (a closed hollow body) or faces of its own body, and refuses the faces of another", () => {
    expect(problemsWith("shell", { openFaces: [] })).toEqual([]);
    expect(problemsWith("shell", { side: "both", openFaces: [FACE, { body: BASE_BODY, face: "f2:start" }] })).toEqual([]);
    expect(joined(problemsWith("shell", { openFaces: [{ body: "b2", face: "f9:end" }] }, withSecondBody))).toContain("openFaces[0].body (f10) is \"b2\", but the step changes body \"b1\"");
    expect(joined(problemsWith("shell", { body: "b9" }))).toContain("body (f10) names the body \"b9\" to change");
    expect(joined(problemsWith("shell", { openFaces: [FACE, FACE] }))).toContain("openFaces[1] (f10) names \"f2:end\" of body b1 a second time");
    expect(joined(problemsWith("shell", { thickness: degQ(1) }))).toContain("thickness (f10) is a length and needs the unit mm");
    expect(fieldSign("shell", ["thickness"])).toBe("positive");
  });

  it("draft takes a plane or an axis for the pull direction and a plane for the neutral plane, and an angle in degrees", () => {
    expect(problemsWith("draft", { pull: { kind: "originAxis", axis: "z" } })).toEqual([]);
    expect(problemsWith("draft", { pull: { kind: "bodyEdge", edge: EDGE } })).toEqual([]);
    expect(problemsWith("draft", { pull: { kind: "bodyFace", face: FACE }, neutral: { kind: "bodyFace", face: FACE }, twoSided: { angle2: degQ(3) }, flip: true })).toEqual([]);
    expect(joined(problemsWith("draft", { pull: { kind: "originPoint" } }))).toContain("pull (f10) is the origin point, which is never an axis");
    expect(joined(problemsWith("draft", { neutral: { kind: "originAxis", axis: "x" } }))).toContain("neutral (f10) is an origin axis, which is never a plane");
    expect(joined(problemsWith("draft", { angle: mmQ(5) }))).toContain("angle (f10) is an angle and needs the unit deg");
    expect(joined(problemsWith("draft", { twoSided: { angle2: mmQ(5) } }))).toContain("twoSided.angle2 (f10)");
    expect(joined(problemsWith("draft", { faces: [] }))).toContain("faces (f10) is empty");
    expect(fieldSign("draft", ["angle"])).toBe("nonZero");
  });

  it("draft reads a construction plane or axis as the pull direction by the type of the construction step, and refuses a construction point", () => {
    const withDatum = (type: "constructionPlane" | "constructionAxis" | "constructionPoint") => (doc: HalfCubeDocument): HalfCubeDocument => {
      const datum = KIND_SAMPLES[type]().timeline.at(-1)!;
      return { ...doc, timeline: [...doc.timeline.slice(0, -1), { ...datum, id: "f9" }, ...doc.timeline.slice(-1)] };
    };
    const pull = { kind: "construction", step: "f9" };
    expect(problemsWith("draft", { pull }, withDatum("constructionPlane"))).toEqual([]);
    expect(problemsWith("draft", { pull }, withDatum("constructionAxis"))).toEqual([]);
    expect(joined(problemsWith("draft", { pull }, withDatum("constructionPoint")))).toContain("pull (f10) refers to \"f9\", which is no constructionAxis step");
  });

  it("offset face takes a distance in mm other than 0 for any tool, and faces of one body", () => {
    expect(problemsWith("offsetFace", { tool: "pressPull", distance: mmQ(-2) })).toEqual([]);
    expect(fieldSign("offsetFace", ["distance"])).toBe("nonZero");
    expect(joined(problemsWith("offsetFace", { distance: degQ(2) }))).toContain("distance (f10) is a length and needs the unit mm");
    expect(joined(problemsWith("offsetFace", { faces: [FACE, { body: "b2", face: "f9:end" }] }, withSecondBody))).toContain("faces[1].body (f10) is \"b2\", but the step changes body \"b1\"");
  });
});

describe("scale, combine and remove", () => {
  it("scale changes each body it names; combine changes its target and only reads its tools, which end with it unless they are kept", () => {
    expect(bodiesUsedBy(sampleStep("scale"))).toEqual([{ body: BASE_BODY, change: true }]);
    const combine = sampleStep("combine");
    expect(bodiesUsedBy(combine)).toEqual([{ body: BASE_BODY, change: true }, { body: "b2", change: false }]);
    expect(changedBodies(combine)).toEqual([BASE_BODY]);
    expect(bodiesEndedBy(combine)).toEqual(["b2"]);
    expect(bodiesEndedBy({ ...combine, keepTools: true })).toEqual([]);
    expect(makesBody(combine)).toBe(false);
  });

  it("remove only reads its bodies, and they end with it", () => {
    const remove = sampleStep("remove");
    expect(bodiesUsedBy(remove)).toEqual([{ body: BASE_BODY, change: false }]);
    expect(changedBodies(remove)).toEqual([]);
    expect(bodiesEndedBy(remove)).toEqual([BASE_BODY]);
    expect(usedBodies(remove)).toEqual([BASE_BODY]);
  });

  it("offer a body only until the step that ended it: the dialogs of later steps never list it", () => {
    const remove = sampleStep("remove");
    const doc = KIND_SAMPLES.remove();
    expect(bodiesBefore(doc, null, null)).toEqual([]);
    // Editing the step itself, or a step before it, still sees the body.
    expect(bodiesBefore(doc, remove.id, null)).toEqual([BASE_BODY]);
    const combined = KIND_SAMPLES.combine();
    expect(bodiesBefore(combined, null, null)).toEqual([BASE_BODY]);
    expect(bodiesBefore({ ...combined, timeline: combined.timeline.map((f) => (f.type === "combine" ? { ...f, keepTools: true } : f)) }, null, null)).toEqual([BASE_BODY, "b2"]);
  });

  it("scale asks for bodies an earlier step makes, each once, a point, and exactly one of factor and factors", () => {
    expect(problemsWith("scale", { factor: undefined, factors: { x: { value: 1 }, y: { value: 2 }, z: { value: 3 } } })).toEqual([]);
    expect(joined(problemsWith("scale", { bodies: [] }))).toContain("bodies (f10) is empty");
    expect(joined(problemsWith("scale", { bodies: ["b9"] }))).toContain("bodies[0] (f10) names the body \"b9\" to change");
    expect(joined(problemsWith("scale", { bodies: [BASE_BODY, BASE_BODY] }))).toContain("bodies[1] (f10) names the body \"b1\" a second time");
    expect(joined(problemsWith("scale", { point: { kind: "originPlane", plane: "xy" } }))).toContain("point (f10) is an origin plane, which is never a point");
    expect(joined(problemsWith("scale", { factors: { x: { value: 1 }, y: { value: 1 }, z: { value: 1 } } }))).toContain("has both factor and factors");
    expect(joined(problemsWith("scale", { factor: undefined }))).toContain("has neither factor nor factors");
    expect(fieldSign("scale", ["factor"])).toBe("positive");
    expect(fieldSign("scale", ["factors", "y"])).toBe("positive");
  });

  it("combine refuses the target as a tool, a tool named twice, no tool, and a body no step makes", () => {
    expect(problemsWith("combine", { operation: "cut", keepTools: true })).toEqual([]);
    expect(joined(problemsWith("combine", { tools: [BASE_BODY] }))).toContain("tools[0] (f10) is the target body \"b1\"");
    expect(joined(problemsWith("combine", { tools: ["b2", "b2"] }))).toContain("tools[1] (f10) names the body \"b2\" a second time");
    expect(joined(problemsWith("combine", { tools: [] }))).toContain("tools (f10) is empty");
    expect(joined(problemsWith("combine", { tools: ["b9"] }))).toContain("tools[0] (f10) names the body \"b9\"");
    expect(joined(problemsWith("combine", { target: "b9" }))).toContain("target (f10) names the body \"b9\" to change");
  });

  it("remove asks for at least one body an earlier step makes, each once", () => {
    expect(joined(problemsWith("remove", { bodies: [] }))).toContain("bodies (f10) is empty");
    expect(joined(problemsWith("remove", { bodies: ["b9"] }))).toContain("bodies[0] (f10) names the body \"b9\"");
    expect(joined(problemsWith("remove", { bodies: [BASE_BODY, BASE_BODY] }))).toContain("bodies[1] (f10) names the body \"b1\" a second time");
  });
});

describe("replace face and the three splits", () => {
  it("replace face takes a plane or a face as its target, never an axis", () => {
    expect(problemsWith("replaceFace", { target: { kind: "bodyFace", face: FACE } })).toEqual([]);
    expect(joined(problemsWith("replaceFace", { target: { kind: "originAxis", axis: "x" } }))).toContain("target (f10) is an origin axis, which is never a plane");
    expect(joined(problemsWith("replaceFace", { faces: [] }))).toContain("faces (f10) is empty");
    expect(bodiesUsedBy(sampleStep("replaceFace"))).toEqual([{ body: BASE_BODY, change: true }]);
  });

  it("split face takes a plane, a face or curves of an earlier sketch, never a body", () => {
    expect(problemsWith("splitFace", { tool: { kind: "face", face: { body: BASE_BODY, face: "f2:start" } } })).toEqual([]);
    expect(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" } })).toEqual([]);
    expect(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "along", direction: { kind: "originAxis", axis: "z" } } })).toEqual([]);
    expect(joined(problemsWith("splitFace", { tool: { kind: "body", body: BASE_BODY } }))).toContain("tool (f10) is a body; this step splits with a plane, a face or curves only");
    expect(joined(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "along" } }))).toContain("tool.direction (f10) is missing");
    expect(joined(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f1", curves: ["l1"], project: "normal", direction: { kind: "originAxis", axis: "z" } } }))).toContain("tool.direction (f10) is only allowed with project along");
    expect(joined(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f9", curves: ["l1"], project: "normal" } }))).toContain("which is no sketch earlier in the timeline");
    expect(joined(problemsWith("splitFace", { tool: { kind: "curves", sketch: "f1", curves: [], project: "normal" } }))).toContain("tool.curves (f10) is empty");
    expect(joined(problemsWith("splitFace", { tool: { kind: "plane", plane: { kind: "originAxis", axis: "x" } } }))).toContain("tool.plane (f10) is an origin axis, which is never a plane");
  });

  it("split body makes the pieces the components list as created by it, and refuses a tool that is the body itself, curves or no tool", () => {
    const step = sampleStep("splitBody");
    const doc = KIND_SAMPLES.splitBody();
    expect(makesBody(step)).toBe(false);
    expect(bodiesMadeBy(step, doc)).toEqual([NEW_BODY]);
    expect(bodiesUsedBy(step)).toEqual([{ body: BASE_BODY, change: true }]);
    expect(problemsWith("splitBody", { tools: [{ kind: "plane", plane: { kind: "originPlane", plane: "yz" } }, { kind: "face", face: { body: BASE_BODY, face: "f2:start" } }], extendTool: true })).toEqual([]);
    expect(joined(problemsWith("splitBody", { tools: [] }))).toContain("tools (f10) is empty");
    expect(joined(problemsWith("splitBody", { tools: [{ kind: "body", body: BASE_BODY }] }))).toContain("tools[0] (f10) is the body \"b1\" that is split");
    expect(joined(problemsWith("splitBody", { tools: [{ kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" }] }))).toContain("tools[0] (f10) are curves; this step splits with a plane, a face or a body only");
    expect(joined(problemsWith("splitBody", { body: "b9" }))).toContain("body (f10) names the body \"b9\" to change");
  });

  it("split body takes another body as a tool, which it only reads", () => {
    const doc = withToolBody({ ...sampleStep("splitBody"), tools: [{ kind: "body", body: "b2" }] }, ["b3"]);
    expect(documentProblems(doc)).toEqual([]);
    const step = doc.timeline.at(-1)!;
    expect(bodiesUsedBy(step)).toEqual([{ body: BASE_BODY, change: true }, { body: "b2", change: false }]);
    expect(stepNeeds(step, doc).sort()).toEqual(["f2", "f9"]);
  });

  it("split silhouette has exactly one of faces and body, and a direction that is a plane or an axis", () => {
    expect(problemsWith("splitSilhouette", { faces: undefined, body: BASE_BODY })).toEqual([]);
    expect(problemsWith("splitSilhouette", { direction: { kind: "originAxis", axis: "y" } })).toEqual([]);
    expect(joined(problemsWith("splitSilhouette", { body: BASE_BODY }))).toContain("has both faces and body");
    expect(joined(problemsWith("splitSilhouette", { faces: undefined }))).toContain("has neither faces nor body");
    expect(joined(problemsWith("splitSilhouette", { faces: [] }))).toContain("faces (f10) is empty");
    expect(joined(problemsWith("splitSilhouette", { direction: { kind: "originPoint" } }))).toContain("direction (f10) is the origin point, which is never an axis");
    expect(bodiesUsedBy({ ...sampleStep("splitSilhouette"), faces: undefined, body: BASE_BODY })).toEqual([{ body: BASE_BODY, change: true }]);
  });
});

describe("move and align", () => {
  it("move without a copy changes its objects and makes no body; with a copy it reads them and makes the bodies the components list", () => {
    const move = sampleStep("move");
    expect(bodiesUsedBy(move)).toEqual([{ body: BASE_BODY, change: true }]);
    expect(bodiesMadeBy(move, KIND_SAMPLES.move())).toEqual([]);
    const copy = { ...move, copy: true };
    const doc = withStep(copy, [NEW_BODY]);
    expect(documentProblems(doc)).toEqual([]);
    expect(bodiesUsedBy(copy)).toEqual([{ body: BASE_BODY, change: false }]);
    expect(bodiesMadeBy(copy, doc)).toEqual([NEW_BODY]);
    expect(bodiesMadeBy(copy, withStep(copy))).toEqual([]);
    const align = { ...sampleStep("align"), copy: true };
    expect(bodiesMadeBy(align, withStep(align, [NEW_BODY]))).toEqual([NEW_BODY]);
    expect(changedBodies(align)).toEqual([]);
  });

  it("a body that a copy lists is made once: one an earlier step makes already is refused, with the path of the step", () => {
    // The box f9 makes b2, but the components list b2 as made by the copy: the copy would make it a second time (the engine's createListedBodies).
    const copy = { ...sampleStep("move"), copy: true };
    const doc = withToolBody(copy);
    const root = doc.components[0]!;
    const twice = { ...doc, components: [{ ...root, bodies: root.bodies.map((b) => (b.id === "b2" ? { ...b, createdBy: copy.id } : b)) }] };
    expect(joined(documentProblems(twice))).toContain("document.timeline[3] (f10): the body \"b2\" is created twice");
  });

  it("move takes a vector in mm, an axis and an angle in degrees, two points, or a free matrix of 12 numbers", () => {
    const base = sampleStep("move");
    expect(problemsWith("move", { transform: { kind: "rotate", axis: { kind: "originAxis", axis: "z" }, angle: degQ(90) } })).toEqual([]);
    expect(problemsWith("move", { transform: { kind: "pointToPoint", from: { kind: "originPoint" }, to: { kind: "bodyVertex", vertex: { body: BASE_BODY, vertex: "f2:end:p1" } } } })).toEqual([]);
    expect(problemsWith("move", { transform: { kind: "free", matrix: [1, 0, 0, 5, 0, 1, 0, 0, 0, 0, 1, 0] } })).toEqual([]);
    expect(base.transform.kind).toBe("translate");
    expect(joined(problemsWith("move", { transform: { kind: "translate", vector: { x: degQ(1), y: mmQ(0), z: mmQ(0) } } }))).toContain("transform.vector.x (f10) is a length and needs the unit mm");
    expect(joined(problemsWith("move", { transform: { kind: "rotate", axis: { kind: "originAxis", axis: "z" }, angle: mmQ(1) } }))).toContain("transform.angle (f10) is an angle and needs the unit deg");
    expect(joined(problemsWith("move", { transform: { kind: "rotate", axis: { kind: "originPlane", plane: "xy" }, angle: degQ(1) } }))).toContain("transform.axis (f10) is an origin plane, which is never an axis");
    expect(joined(problemsWith("move", { transform: { kind: "pointToPoint", from: { kind: "originAxis", axis: "x" }, to: { kind: "originPoint" } } }))).toContain("transform.from (f10) is an origin axis, which is never a point");
    expect(joined(problemsWith("move", { transform: { kind: "free", matrix: [1, 0, 0] } }))).toContain(`transform.matrix (f10) has 3 numbers; a free move needs exactly ${MOVE_MATRIX_SIZE}`);
  });

  it("move and align ask for at least one body an earlier step makes, each once", () => {
    for (const type of ["move", "align"] as const) {
      expect(joined(problemsWith(type, { objects: [] }))).toContain("objects (f10) is empty");
      expect(joined(problemsWith(type, { objects: ["b9"] }))).toContain("objects[0] (f10) names the body \"b9\"");
      expect(joined(problemsWith(type, { objects: [BASE_BODY, BASE_BODY] }))).toContain("objects[1] (f10) names the body \"b1\" a second time");
    }
  });

  it("align takes two references of one kind, told by the first: a plane on a plane, an axis on an axis, a point on a point", () => {
    expect(problemsWith("align", { from: { kind: "bodyFace", face: FACE }, to: { kind: "originPlane", plane: "xy" }, flip: true })).toEqual([]);
    expect(problemsWith("align", { from: { kind: "bodyEdge", edge: EDGE }, to: { kind: "originAxis", axis: "x" } })).toEqual([]);
    expect(problemsWith("align", { from: { kind: "originPoint" }, to: { kind: "bodyVertex", vertex: { body: BASE_BODY, vertex: "f2:end:p1" } } })).toEqual([]);
    expect(joined(problemsWith("align", { from: { kind: "originPlane", plane: "xy" }, to: { kind: "originPoint" } }))).toContain("to (f10) is the origin point, which is never a plane");
    expect(joined(problemsWith("align", { from: { kind: "originAxis", axis: "x" }, to: { kind: "originPlane", plane: "xy" } }))).toContain("to (f10) is an origin plane, which is never an axis");
    expect(joined(problemsWith("align", { from: { kind: "originPoint" }, to: { kind: "originAxis", axis: "x" } }))).toContain("to (f10) is an origin axis, which is never a point");
  });

  it("align never takes a 3D curve, on either side: it counts as an axis there and a 3D curve is a curve only, so it is refused with that reason (as the engine does)", () => {
    const curve: GeomRef = { kind: "curve3d", step: "f5" };
    const want = alignWant(curve);
    expect(typeof want === "function" ? want({ earlier: new Map() } as unknown as StepCheck) : want).toBe("axis");
    expect(geomRefFits(curve, "axis")).toBe(false);
    expect(joined(problemsWith("align", { from: curve, to: { kind: "originAxis", axis: "x" } }))).toContain("from (f10) is a 3D curve, which is never an axis");
    expect(joined(problemsWith("align", { from: { kind: "bodyEdge", edge: EDGE }, to: curve }))).toContain("to (f10) is a 3D curve, which is never an axis");
  });
});
