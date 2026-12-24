// The rules of the step kinds (document/kinds/): every kind of the protocol has an entry, each sample document of a kind loads, validates and
// shows in the timeline, and the questions the app asks of a step (bodies made and used, steps needed, problems, sign rules, model limits)
// are answered from those rules. The texts of the problems are the ones the engine's twin checks name by path, so a document with a step of
// the wrong shape is refused when it is opened.
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/index.ts";
import {
  allKindRules,
  bodiesBefore,
  bodiesMadeBy,
  bodiesUsedBy,
  changedBodies,
  fieldSign,
  kindRules,
  laterUsesOfBody,
  makesBody,
  modelLimitProblems,
  stepNeeds,
  stepProblems,
  usedBodies,
} from "../../../app/src/document/index.ts";
import { KIND_RULES } from "../../../app/src/document/kinds/index.ts";
import { stepRefs } from "../../../app/src/document/kinds/derive.ts";
import { operationProblems, splitTargets, targetsOf } from "../../../app/src/document/kinds/body-operation.ts";
import { geomRefFits, geomRefProblems, GEOM_KIND_FITS } from "../../../app/src/document/kinds/geom-ref.ts";
import type { StepCheck } from "../../../app/src/document/kinds/types.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { buildTimeline, type TimelineText } from "../../../app/src/screens/main/timeline-model.ts";
import { allSteps, glyphOfStep, stepFor } from "../../../app/src/steps/registry.ts";
import { BASE_BODY, KIND_SAMPLES, NEW_BODY, STEP, sampleStep, withStep } from "../../fixtures/kinds/samples.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";

const KINDS = Object.keys(KIND_SAMPLES) as Feature["type"][];

const text: TimelineText = {
  line: "Linie",
  construction: "Hilfslinie",
  rectangle: "Rechteck",
  circle: "Kreis",
  shape: (kind, n) => `${kind} ${n}`,
  constructionNamed: (name) => name,
  dimension: () => "d",
  constraint: () => "c",
};

/** The base document with the step changed; the problems of the whole document. */
const problemsWith = (type: Feature["type"], change: (step: Feature) => Feature): string[] => {
  const doc = KIND_SAMPLES[type]();
  return documentProblems({ ...doc, timeline: doc.timeline.map((f) => (f.id === sampleStep(type).id ? change(f) : f)) });
};
const patch = (fields: Record<string, unknown>) => (step: Feature): Feature => ({ ...step, ...fields });

describe("the register of rules", () => {
  it("has an entry for every kind of the protocol, each under its own type", () => {
    expect(Object.keys(KIND_RULES).sort()).toEqual([...KINDS].sort());
    for (const [type, rules] of Object.entries(KIND_RULES)) expect(rules.type).toBe(type);
    expect(allKindRules().map((r) => r.type)).toEqual([...KINDS].sort());
  });

  it("answers undefined for a type no kind has (a document of a newer program)", () => {
    expect(kindRules("hologram")).toBeUndefined();
    expect(stepRefs({ type: "hologram" } as unknown as Feature)).toEqual([]);
  });

  it("is the register of the descriptors one to one: a descriptor for every kind, and no kind without rules", () => {
    expect(allSteps().map((d) => d.type)).toEqual([...KINDS].sort());
  });
});

describe.each(KINDS)("the sample document of %s", (type) => {
  const doc = KIND_SAMPLES[type]();
  const step = sampleStep(type);

  it("loads and passes the document check, and writes and reads again unchanged", () => {
    expect(documentProblems(doc)).toEqual([]);
    expect(JSON.parse(serializeDocument(doc))).toEqual(doc);
  });

  it("appears in the timeline with its own kind and icon", () => {
    const rows = buildTimeline(doc, [], text);
    const row = rows.find((r) => r.featureId === step.id);
    expect(row?.kind).toBe(type);
    // The icon of a row is the one of its step: the kind's own, or for a datum step the one of its method (glyphOfStep).
    expect(row?.glyph).toBe(glyphOfStep(step));
    expect(row?.glyph).toBe(stepFor(step).glyphOf ? glyphOfStep(step) : stepFor(step).glyph);
    expect(row?.glyph).not.toBe("warning");
    expect(row?.label).toBe(step.name);
  });

  it("is told apart from every other kind by its descriptor", () => {
    expect(stepFor(step).is(step)).toBe(true);
    expect(allSteps().filter((d) => d.is(step)).map((d) => d.type)).toEqual([type]);
  });

  it("has the descriptor answer what its rules answer", () => {
    const d = stepFor(step);
    expect(d.makesBody(step)).toBe(makesBody(step));
    expect(d.affectedBodies(step)).toEqual(type === "sketch" ? [] : usedBodies(step));
    expect(d.changesBodies(step)).toEqual(changedBodies(step));
    expect(d.needs(step, doc)).toEqual(stepNeeds(step, doc));
  });

  it("has no problem at its place, and has one exactly when it needs an earlier step that is gone", () => {
    expect(stepProblems(doc)).toEqual([]);
    const lonely: HalfCubeDocument = { ...doc, timeline: [step] };
    expect(stepProblems(lonely).length > 0).toBe(stepNeeds(step, doc).length > 0);
  });
});

describe("which bodies a step makes and works on", () => {
  it("a primitive, a revolution, a sweep, a loft, a pipe, a coil, a mirror and a thickening make the body they name", () => {
    for (const type of ["box", "cylinder", "sphere", "torus", "coil", "revolve", "sweep", "loft", "pipe", "mirror", "thicken"] as const) {
      const doc = KIND_SAMPLES[type]();
      expect([type, makesBody(sampleStep(type)), bodiesMadeBy(sampleStep(type), doc)]).toEqual([type, true, [NEW_BODY]]);
    }
  });

  it("a pattern makes one body per copy: the one it names and the others the components list as made by it", () => {
    const doc = KIND_SAMPLES.pattern();
    expect(bodiesMadeBy(sampleStep("pattern"), doc)).toEqual([NEW_BODY, "b3"]);
  });

  it("a hole, a rib, a web, an emboss and a modelled thread change the body they work in; a plain thread only reads its face", () => {
    for (const type of ["hole", "rib", "web", "emboss"] as const) {
      expect([type, changedBodies(sampleStep(type)), makesBody(sampleStep(type))]).toEqual([type, [BASE_BODY], false]);
    }
    const thread = sampleStep("thread");
    expect(bodiesUsedBy(thread)).toEqual([{ body: BASE_BODY, change: false }]);
    expect(changedBodies({ ...thread, modelled: true })).toEqual([BASE_BODY]);
  });

  it("a construction step makes and changes no body and reads the body of its reference", () => {
    expect(makesBody(sampleStep("constructionPlane"))).toBe(false);
    expect(usedBodies(sampleStep("constructionPlane"))).toEqual([]);
    expect(usedBodies(sampleStep("constructionAxis"))).toEqual([BASE_BODY]);
    expect(changedBodies(sampleStep("constructionPoint"))).toEqual([]);
  });

  it("a cut and an intersect change every target, a join exactly one", () => {
    const box = sampleStep("box");
    expect(changedBodies({ ...box, operation: "cut", body: BASE_BODY, moreTargets: ["b4"] })).toEqual([BASE_BODY, "b4"]);
    expect(changedBodies({ ...box, operation: "intersect", body: BASE_BODY })).toEqual([BASE_BODY]);
    expect(changedBodies({ ...box, operation: "join", body: BASE_BODY })).toEqual([BASE_BODY]);
    expect(changedBodies(box)).toEqual([]);
    expect(targetsOf({ operation: "newBody", body: "b9" })).toEqual([]);
    expect(splitTargets(["b1", "b2", "b3"])).toEqual({ body: "b1", moreTargets: ["b2", "b3"] });
    expect(splitTargets(["b1"])).toEqual({ body: "b1" });
  });

  it("the bodies a step at a place may use are those the steps before it make, whatever the kind", () => {
    const doc = withStep({ ...sampleStep("box"), id: "f20", operation: "newBody", body: "b2" }, ["b2"]);
    // The box of the sample is made by STEP; the document's own box step is f20 here, so only the base body counts before it.
    expect(bodiesBefore({ ...doc, rollbackBefore: undefined }, "f20", null)).toEqual([BASE_BODY]);
    expect(bodiesBefore({ ...doc, rollbackBefore: undefined }, null, null)).toEqual([BASE_BODY]);
    // Every body a step makes counts, the copies of a pattern too.
    const sample = KIND_SAMPLES.pattern();
    expect(bodiesBefore({ ...sample, rollbackBefore: undefined }, STEP, null)).toEqual([BASE_BODY]);
    expect(bodiesBefore({ ...sample, rollbackBefore: undefined }, null, null)).toEqual([BASE_BODY, NEW_BODY, "b3"]);
  });

  it("the steps after one that use its body are found for every kind", () => {
    const doc = KIND_SAMPLES.hole();
    expect(laterUsesOfBody(doc, "f2", BASE_BODY)).toEqual([STEP]);
    expect(laterUsesOfBody(KIND_SAMPLES.mirror(), "f2", BASE_BODY)).toEqual([STEP]);
    expect(laterUsesOfBody(KIND_SAMPLES.sphere(), "f2", BASE_BODY)).toEqual([]);
    expect(laterUsesOfBody(KIND_SAMPLES.sketch(), "f2", BASE_BODY)).toEqual(["f5"]);
  });
});

describe("the steps a step cannot exist without", () => {
  it("lists the sketch of a profile, the step of a body and the step a part's name starts with, each once", () => {
    const doc = KIND_SAMPLES.emboss();
    expect(stepNeeds(sampleStep("emboss"), doc)).toEqual(["f1", "f2"]);
    expect(stepNeeds(sampleStep("thicken"), KIND_SAMPLES.thicken())).toEqual(["f2"]);
  });

  it("lists the construction step of a plane, and the step that made a plane's face", () => {
    const doc = KIND_SAMPLES.constructionPlane();
    const sketch = { ...sampleStep("sketch"), plane: { kind: "construction" as const, step: STEP, up: { x: 0, y: 1, z: 0 } } };
    expect(stepNeeds(sketch, doc)).toEqual([STEP]);
    expect(stepNeeds(sampleStep("sketch"), KIND_SAMPLES.sketch())).toEqual(["f2"]);
  });

  it("lists the targets' steps of a cut as well", () => {
    const box = { ...sampleStep("box"), operation: "cut" as const, body: BASE_BODY };
    expect(stepNeeds(box, KIND_SAMPLES.box())).toEqual(["f2"]);
  });
});

describe("what the document check holds against a step, with its path", () => {
  it("a reference to a body no earlier step makes", () => {
    expect(problemsWith("hole", patch({ body: "b9" }))).toEqual([`document.timeline[2].body (${STEP}) names the body "b9" to change, which no earlier step of the timeline creates.`]);
    expect(problemsWith("emboss", patch({ faces: [{ body: "b9", face: "f2:end" }] }))).toEqual([
      `document.timeline[2].faces[0].body (${STEP}) names the body "b9", which no earlier step of the timeline creates.`,
    ]);
  });

  it("a profile of a sketch that does not come before", () => {
    expect(problemsWith("revolve", patch({ profiles: [{ sketch: "f9", region: "r" }] }))).toEqual([
      `document.timeline[2].profiles[0].sketch (${STEP}) refers to "f9", which is no sketch earlier in the timeline.`,
    ]);
  });

  it("an empty list of what the step works on", () => {
    expect(problemsWith("revolve", patch({ profiles: [] }))).toEqual([`document.timeline[2].profiles (${STEP}) is empty; the step needs at least 1 of the sketch regions.`]);
    expect(problemsWith("thicken", patch({ faces: [] }))).toEqual([`document.timeline[2].faces (${STEP}) is empty; the step needs at least 1 of the faces.`]);
    expect(problemsWith("mirror", patch({ objects: [] }))).toEqual([`document.timeline[2].objects (${STEP}) is empty; the step needs at least one object to copy.`]);
  });

  it("a kind of reference that can never serve the field", () => {
    expect(problemsWith("revolve", patch({ axis: { kind: "originPlane", plane: "xy" } }))).toEqual([
      `document.timeline[2].axis (${STEP}) is an origin plane, which is never an axis; this field needs an axis.`,
    ]);
    expect(problemsWith("mirror", patch({ plane: { kind: "originAxis", axis: "x" } }))[0]).toContain("is an origin axis, which is never a plane");
    expect(problemsWith("constructionAxis", patch({ definition: { kind: "twoPoints", point1: { kind: "originPoint" }, point2: { kind: "originPlane", plane: "xy" } } }))[0]).toContain(
      "is an origin plane, which is never a point",
    );
  });

  it("a construction step that is none, or comes later, or is of the wrong type", () => {
    const bad = { kind: "construction", step: "f99" } as const;
    expect(problemsWith("mirror", patch({ plane: bad }))).toEqual([
      `document.timeline[2].plane (${STEP}) refers to "f99", which is no constructionPlane step earlier in the timeline; this field needs a plane.`,
    ]);
    // A sketch is no construction step.
    expect(problemsWith("mirror", patch({ plane: { kind: "construction", step: "f1" } }))[0]).toContain("no constructionPlane step");
  });

  it("a sketch curve or point that the sketch does not have, a line asked for as an axis that is a circle", () => {
    expect(problemsWith("revolve", patch({ axis: { kind: "sketchCurve", sketch: "f1", curve: "l99" } }))[0]).toContain(`names "l99", which is no line of sketch f1`);
    expect(problemsWith("hole", patch({ placement: { kind: "points", points: [{ kind: "sketchPoint", sketch: "f1", point: "p99" }] } }))[0]).toContain(`which is no point of sketch f1`);
  });

  it("a step of the wrong shape: two ways to say one thing, or one without the other", () => {
    expect(problemsWith("hole", patch({ throughAll: undefined }))[0]).toContain("has neither depth nor throughAll");
    expect(problemsWith("hole", patch({ depth: mmQ(3) }))[0]).toContain("has both depth and throughAll");
    expect(problemsWith("pipe", patch({ hollow: true }))[0]).toContain("belongs to a hollow pipe and only to it");
    expect(problemsWith("loft", patch({ guide: "rails" }))[0]).toContain(".rails");
    expect(problemsWith("loft", patch({ sections: [{ profile: { sketch: "f1", region: "r" } }, { profile: { sketch: "f1", region: "r" }, point: { kind: "originPoint" } }] }))[0]).toContain(
      "has both profile and point",
    );
    expect(problemsWith("loft", patch({ sections: [{ profile: { sketch: "f1", region: "r" } }] }))[0]).toContain("has 1 sections; it needs at least 2");
    expect(problemsWith("constructionPlane", patch({ definition: { kind: "threePoints", points: [{ kind: "originPoint" }, { kind: "originPoint" }] } }))[0]).toContain("has 2 points; a plane through points needs 3");
  });

  it("the body a step makes: listed as made by the step, and made once", () => {
    const box = sampleStep("box");
    expect(problemsWith("box", patch({ body: "b7" }))).toEqual([`document.timeline[2].body (${STEP}) names the body "b7", which no component lists.`]);
    const doc = KIND_SAMPLES.box();
    const twice = { ...doc, timeline: [...doc.timeline, { ...box, id: "f11", name: "box2" }] };
    expect(stepProblems(twice)).toEqual([`document.timeline[3].body (f11): the body "b2" is listed as made by "${STEP}".`, `document.timeline[3].body (f11): the body "b2" is made twice.`]);
  });

  it("every other body a pattern or a mirror lists as made by the step is made once too", () => {
    const doc = KIND_SAMPLES.pattern();
    const pattern = sampleStep("pattern");
    // A second step with the same id finds the copies made already (a document must never have two steps of one id).
    const twice = { ...doc, timeline: [...doc.timeline, pattern] };
    expect(stepProblems(twice)).toEqual([
      `document.timeline[3].body (${STEP}): the body "b2" is made twice.`,
      `document.timeline[3] (${STEP}): the body "b3" is made twice.`,
    ]);
  });

  it("a target of a join, cut or intersect that no earlier step makes, or that is named twice, or a moreTargets that belongs to none", () => {
    const box = { ...sampleStep("box"), operation: "cut" as const, body: BASE_BODY };
    const doc = KIND_SAMPLES.box();
    const check = (step: Feature): string[] => stepProblems({ ...doc, timeline: [...doc.timeline.slice(0, 2), step] });
    expect(check({ ...box, moreTargets: ["b9"] })).toEqual([`document.timeline[2].moreTargets[0] (${STEP}) names the body "b9" to cut, which no earlier step of the timeline creates.`]);
    expect(check({ ...box, moreTargets: [BASE_BODY] })).toEqual([`document.timeline[2].moreTargets[0] (${STEP}) names the body "b1" twice as a target.`]);
    expect(check({ ...box, operation: "join", moreTargets: ["b9"] })[0]).toContain("only allowed with cut and intersect; a join changes exactly one body");
    expect(check({ ...box, operation: "newBody", body: NEW_BODY, moreTargets: [BASE_BODY] })[0]).toContain("only allowed with cut and intersect, not with newBody");
    expect(check({ ...box, operation: "intersect", body: "b9" })).toEqual([`document.timeline[2].body (${STEP}) names the body "b9" to intersect, which no earlier step of the timeline creates.`]);
  });

  it("a step is checked against what comes before it, not what comes after", () => {
    const doc = KIND_SAMPLES.box();
    const [sketch, extrude, box] = doc.timeline as [Feature, Feature, Feature];
    const swapped = { ...doc, timeline: [sketch, { ...box, operation: "join" as const, body: BASE_BODY }, extrude] };
    expect(stepProblems(swapped)).toEqual([`document.timeline[1].body (${STEP}) names the body "b1" to join to, which no earlier step of the timeline creates.`]);
  });

  it("the check of one kind alone sees the steps before it as what exists", () => {
    const doc = KIND_SAMPLES.hole();
    expect(stepProblems(doc, "hole")).toEqual([]);
    const broken = { ...doc, timeline: doc.timeline.map((f) => (f.type === "hole" ? { ...f, body: "b9" } : f)) as Feature[] };
    expect(stepProblems(broken, "extrude")).toEqual([]);
    expect(stepProblems(broken, "hole")).toHaveLength(1);
  });

  it("a plane of a step: a face of a body no earlier step makes, a construction plane that is none, an up direction of 0", () => {
    const up0 = { x: 0, y: 0, z: 0 };
    expect(problemsWith("box", patch({ plane: { kind: "bodyFace", face: { body: "b9", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } } }))).toEqual([
      `document.timeline[2].plane.face.body (${STEP}) names the body "b9", which no earlier step of the timeline creates.`,
    ]);
    expect(problemsWith("box", patch({ plane: { kind: "construction", step: "f99", up: up0 } }))).toEqual([
      `document.timeline[2].plane.step (${STEP}) refers to "f99", which is no constructionPlane step earlier in the timeline.`,
      `document.timeline[2].plane.up (${STEP}) must be a finite direction other than 0, got (0, 0, 0).`,
    ]);
    // A sketch on the plane of a construction step before it.
    const doc = KIND_SAMPLES.constructionPlane();
    const onPlane = { ...sampleStep("sketch"), id: "f11", plane: { kind: "construction" as const, step: STEP, up: { x: 0, y: 1, z: 0 } } };
    expect(stepProblems({ ...doc, timeline: [...doc.timeline, onPlane] })).toEqual([]);
  });

  it("keeps the texts of the extrusion and the sketch plane as they were", () => {
    const doc = KIND_SAMPLES.extrude();
    const ex = sampleStep("extrude");
    const check = (step: Feature) => stepProblems({ ...doc, timeline: [doc.timeline[0]!, step] });
    expect(check({ ...ex, profile: { sketch: "f9", region: "r" } })).toEqual([`document.timeline[1].profile.sketch (f2) refers to "f9", which is no sketch earlier in the timeline.`]);
    expect(check({ ...ex, profile: undefined })[0]).toBe("document.timeline[1] (f2) has neither profile nor face; an extrusion needs a sketch region or a body face to start from.");
    expect(check({ ...ex, face: { body: BASE_BODY, face: "f2:end" } })[0]).toBe("document.timeline[1] (f2) has both profile and face; an extrusion starts from exactly one of them.");
    expect(check({ ...ex, profile: undefined, face: { body: "b9", face: "f2:end" } })).toEqual([
      `document.timeline[1].face.body (f2) names the body "b9", which no earlier step of the timeline creates.`,
    ]);
    expect(check({ ...ex, operation: "join", body: "b9" })).toEqual([`document.timeline[1].body (f2) names the body "b9" to join to, which no earlier step of the timeline creates.`]);
  });
});

describe("the table of which reference serves which field", () => {
  it("never lets a plane be an axis or a point, a vertex an axis, an origin axis a plane", () => {
    expect(geomRefFits({ kind: "originAxis" }, "plane")).toBe(false);
    expect(geomRefFits({ kind: "originPlane" }, "axis")).toBe(false);
    expect(geomRefFits({ kind: "bodyVertex" }, "axis")).toBe(false);
    // A body face is a point only as the centre of a sphere or torus (the engine answers reference_unsuitable for any other face); never a curve.
    expect(geomRefFits({ kind: "bodyFace" }, "point")).toBe(true);
    expect(geomRefFits({ kind: "bodyFace" }, "curve")).toBe(false);
    expect(geomRefFits({ kind: "coordinateSystem" }, "curve")).toBe(false);
    expect(geomRefFits({ kind: "bodyEdge" }, "plane")).toBe(false);
    expect(geomRefFits({ kind: "construction" }, "curve")).toBe(false);
    expect(geomRefFits({ kind: "sketchCurve" }, "curve")).toBe(true);
    // A 3D curve is a curve and nothing else (a path, a rail), never a plane, an axis or a point.
    expect(GEOM_KIND_FITS.curve3d).toEqual(["curve"]);
  });

  it("has an entry for every kind of reference, each serving at least one field", () => {
    expect(Object.keys(GEOM_KIND_FITS).sort()).toEqual(["bodyEdge", "bodyFace", "bodyVertex", "construction", "coordinateSystem", "curve3d", "originAxis", "originPlane", "originPoint", "sketchCurve", "sketchPoint"]);
    for (const wants of Object.values(GEOM_KIND_FITS)) expect(wants.length).toBeGreaterThan(0);
  });

  it("checks a face reference with an empty name, and a construction axis where a plane is wanted", () => {
    const doc = KIND_SAMPLES.constructionAxis();
    const earlier = new Map(doc.timeline.map((f) => [f.id, f]));
    const check: StepCheck = { doc, path: "document.timeline[3]", built: new Set([BASE_BODY]), earlier, creatorOf: () => "f2" };
    expect(geomRefProblems({ kind: "bodyFace", face: { body: BASE_BODY, face: "" } }, "plane", "x.plane", STEP, check)).toEqual([`x.plane.face.face (${STEP}) is empty; a reference to a part of a body names it.`]);
    expect(geomRefProblems({ kind: "construction", step: STEP }, "plane", "x.plane", "f11", check)[0]).toContain(`refers to "${STEP}", which is no constructionPlane step`);
    expect(geomRefProblems({ kind: "construction", step: STEP }, "axis", "x.axis", "f11", check)).toEqual([]);
  });

  it("checks the targets of an operation alone", () => {
    const doc = KIND_SAMPLES.box();
    const check: StepCheck = { doc, path: "p", built: new Set(["b1"]), earlier: new Map(), creatorOf: () => undefined };
    expect(operationProblems({ operation: "cut", body: "b1", moreTargets: ["b1"] }, check, "s")).toEqual([`p.moreTargets[0] (s) names the body "b1" twice as a target.`]);
  });
});

describe("the sign rules of the numbers of a step", () => {
  it("come from the kind: a distance, an angle, a pitch, a scale, a thickness", () => {
    expect(fieldSign("extrude", ["distance"])).toBe("nonZero");
    expect(fieldSign("revolve", ["angle"])).toBe("nonZero");
    expect(fieldSign("box", ["width"])).toBe("positive");
    expect(fieldSign("box", ["height"])).toBe("nonZero");
    expect(fieldSign("hole", ["thread", "pitch"])).toBe("positive");
    expect(fieldSign("sweep", ["scale"])).toBe("positive");
    expect(fieldSign("thicken", ["thickness"])).toBe("positive");
    expect(fieldSign("coil", ["revolutions"])).toBe("positive");
  });

  it("are none for a field a kind does not list, a kind that has none and a type no kind has", () => {
    expect(fieldSign("extrude", ["width"])).toBeUndefined();
    expect(fieldSign("sketch", ["distance"])).toBeUndefined();
    expect(fieldSign("hologram", ["distance"])).toBeUndefined();
    // Names of Object.prototype are no rules.
    expect(fieldSign("extrude", ["constructor"])).toBeUndefined();
  });
});

describe("the model limits of a step", () => {
  const doc = (type: Feature["type"], change: (s: Feature) => Feature) => {
    const d = KIND_SAMPLES[type]();
    return { ...d, timeline: d.timeline.map((f) => (f.id === sampleStep(type).id ? change(f) : f)) };
  };

  it("hold for a length of any kind of step, with the path of the value", () => {
    expect(modelLimitProblems(doc("extrude", patch({ distance: mmQ(1e9) })))).toHaveLength(1);
    expect(modelLimitProblems(doc("extrude", patch({ distance: mmQ(1e9) })))[0]).toContain("document.timeline[1].distance.value");
    expect(modelLimitProblems(doc("box", patch({ width: mmQ(1e9) })))[0]).toContain("document.timeline[2].width.value is 1000000000 mm");
    expect(modelLimitProblems(doc("hole", patch({ thread: { standard: "ISO", size: "M6", pitch: mmQ(1e9), fit: "6H" } })))[0]).toContain("thread.pitch.value");
    expect(modelLimitProblems(doc("constructionPlane", patch({ definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mmQ(-1e9) } })))[0]).toContain(
      "definition.distance.value",
    );
  });

  it("hold for the centre in plane coordinates of a primitive, which is a plain length", () => {
    expect(modelLimitProblems(doc("cylinder", patch({ center: { x: 1e9, y: 0 } })))[0]).toContain("document.timeline[2].center.x is 1000000000 mm");
    expect(modelLimitProblems(doc("coil", patch({ center: { x: 0, y: -1e9 } })))[0]).toContain("center.y");
  });

  it("do not count an angle, and accept what is within the limit", () => {
    expect(modelLimitProblems(doc("revolve", patch({ angle: { value: 1e9, unit: "deg" } })))).toEqual([]);
    expect(modelLimitProblems(doc("box", patch({ width: mmQ(499_000) })))).toEqual([]);
  });

  it("are read tolerantly: a step of a kind nobody knows, or a document that is no document", () => {
    expect(modelLimitProblems({ timeline: [{ type: "hologram", size: { unit: "mm", value: 1e9 } }, 7, null] })).toHaveLength(1);
    expect(modelLimitProblems(null)).toEqual([]);
  });
});

describe("a new document", () => {
  it("is valid and has no step problems", () => {
    expect(documentProblems(createEmptyDocument({ rootName: "Teil" }))).toEqual([]);
  });
});
