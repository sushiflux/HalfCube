// What an extrusion starts from (a sketch region or a body face) and the rules the document schema cannot say.
import { facePlaneRefusal } from "../../../app/src/document/sketch-plane.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";
import { describe, expect, it } from "vitest";
import { bodiesBefore, defaultExtrudeOperation, extrudeInputOf, extrusionProblems, laterUsesOfBody, sketchFaceBody } from "../../../app/src/document/extrude-input.ts";
import type { ExtrudeFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { document, faceDisc, faceJoinDocument, faceSketchDocument, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

const faceStep = (over: Partial<ExtrudeFeature> = {}): ExtrudeFeature => ({
  id: "f3",
  type: "extrude",
  name: "Extrusion2",
  component: "root",
  face: { body: "b1", face: "f2:end" },
  extent: "oneSide",
  distance: mmQ(5),
  operation: "join",
  body: "b1",
  ...over,
});

const withSteps = (...steps: ExtrudeFeature[]): HalfCubeDocument => {
  const doc = document(rectangle(3));
  return { ...doc, timeline: [...doc.timeline, ...steps] };
};

const withBody = (doc: HalfCubeDocument, id: string, createdBy: string): HalfCubeDocument => ({
  ...doc,
  components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id, name: id, createdBy, visible: true }] }],
});

describe("extrusion inputs", () => {
  it("tells a sketch region from a body face, and nothing from neither or both", () => {
    expect(extrudeInputOf({ profile: { sketch: "f1", region: "l1,l2,l3,l4" } })).toEqual({ kind: "profile", profile: { sketch: "f1", region: "l1,l2,l3,l4" } });
    expect(extrudeInputOf({ face: { body: "b1", face: "f2:end" } })).toEqual({ kind: "face", face: { body: "b1", face: "f2:end" } });
    expect(extrudeInputOf({})).toBeNull();
    expect(extrudeInputOf({ profile: { sketch: "f1", region: "x" }, face: { body: "b1", face: "f2:end" } })).toBeNull();
  });

  it("accepts a document from before face inputs unchanged, and a face joined to its own body", () => {
    const old = document(rectangle(3));
    expect(documentProblems(old)).toEqual([]);
    expect(extrusionProblems(old)).toEqual([]);
    expect(documentProblems(faceJoinDocument())).toEqual([]);
    // A new body from a face of another body is fine too.
    expect(documentProblems(withBody(withSteps(faceStep({ operation: "newBody", body: "b2" })), "b2", "f3"))).toEqual([]);
  });

  it("refuses an extrusion with neither or both inputs, with the path", () => {
    const { face: _face, ...noInput } = faceStep();
    expect(documentProblems(withSteps(noInput))).toEqual([
      "document.timeline[2] (f3) has neither profile nor face; an extrusion needs a sketch region or a body face to start from.",
    ]);
    expect(documentProblems(withSteps(faceStep({ profile: { sketch: "f1", region: "l1,l2,l3,l4" } })))).toEqual([
      "document.timeline[2] (f3) has both profile and face; an extrusion starts from exactly one of them.",
    ]);
  });

  it("refuses a join or a face of a body that no earlier step creates", () => {
    const later = withBody(withSteps(faceStep({ body: "b2" }), faceStep({ id: "f4", operation: "newBody", body: "b2", face: { body: "b1", face: "f2:start" } })), "b2", "f4");
    expect(documentProblems(later)).toEqual(['document.timeline[2].body (f3) names the body "b2" to join to, which no earlier step of the timeline creates.']);
    const laterFace = withBody(withSteps(faceStep({ face: { body: "b2", face: "f4:end" } }), faceStep({ id: "f4", operation: "newBody", body: "b2", face: { body: "b1", face: "f2:start" } })), "b2", "f4");
    expect(documentProblems(laterFace)).toEqual(['document.timeline[2].face.body (f3) names the body "b2", which no earlier step of the timeline creates.']);
    expect(documentProblems(withSteps(faceStep({ face: { body: "b9", face: "f2:end" } })))).toEqual([
      'document.timeline[2].face.body (f3) names the body "b9", which no earlier step of the timeline creates.',
    ]);
  });

  it("refuses an operation the format does not know, and a face reference with a missing field", () => {
    // cut and intersect are operations of the extrusion with the extended extrusion; a value outside the enum is still refused.
    expect(documentProblems(withSteps(faceStep({ operation: "bogus" as ExtrudeFeature["operation"] })))).toEqual([
      'document.timeline[2].operation must be one of "newBody", "join", "cut", "intersect", got "bogus".',
    ]);
    expect(documentProblems(withSteps(faceStep({ face: { body: "b1" } as ExtrudeFeature["face"] })))).toEqual(["document.timeline[2].face.face is missing."]);
  });

  it("writes the face after the profile slot, in the fixed key order of the type description", () => {
    const text = serializeDocument(faceJoinDocument());
    const step = text.slice(text.indexOf('"id":"f3"'));
    expect(step.indexOf('"component"')).toBeLessThan(step.indexOf('"face"'));
    expect(step.indexOf('"face"')).toBeLessThan(step.indexOf('"extent"'));
    expect(step).not.toContain('"profile"');
  });
});

describe("the sketch of a region", () => {
  it("must be a sketch step earlier in the timeline, as the engine requires", () => {
    const doc = document(rectangle(3));
    const gone = { ...doc, timeline: doc.timeline.filter((f) => f.id !== "f1") };
    expect(extrusionProblems(gone)).toEqual(['document.timeline[0].profile.sketch (f2) refers to "f1", which is no sketch earlier in the timeline.']);
    const reversed = { ...doc, timeline: [...doc.timeline].reverse() };
    expect(extrusionProblems(reversed)).toEqual(['document.timeline[0].profile.sketch (f2) refers to "f1", which is no sketch earlier in the timeline.']);
  });
});

describe("default operation and the bodies a step may use", () => {
  it("a sketch region makes a new body; a face of body B is joined to B", () => {
    expect(defaultExtrudeOperation({ kind: "profile", profile: { sketch: "f1", region: "l1,l2,l3,l4" } })).toEqual({ operation: "newBody" });
    expect(defaultExtrudeOperation({ kind: "face", face: { body: "b7", face: "f9:end" } })).toEqual({ operation: "join", target: "b7" });
  });

  it("lists the bodies made before a step, and all of them for a new step at the end", () => {
    const doc = withBody(withSteps(faceStep(), faceStep({ id: "f4", operation: "newBody", body: "b2", face: { body: "b1", face: "f2:start" } })), "b2", "f4");
    expect(bodiesBefore(doc, null, null)).toEqual(["b1", "b2"]);
    expect(bodiesBefore(doc, "f4", null)).toEqual(["b1"]);
    expect(bodiesBefore(doc, "f2", null)).toEqual([]);
    expect(bodiesBefore(doc, "f99", null)).toEqual(["b1", "b2"]);
  });

  it("names the later steps that build on a body: face inputs on it and joins into it", () => {
    const doc = withBody(
      withSteps(
        faceStep(),
        faceStep({ id: "f4", operation: "newBody", body: "b2", face: { body: "b1", face: "f2:start" } }),
        faceStep({ id: "f5", face: { body: "b2", face: "f4:end" }, body: "b2" }),
        faceStep({ id: "f6", face: { body: "b2", face: "f4:start" }, body: "b1" }),
      ),
      "b2",
      "f4",
    );
    expect(laterUsesOfBody(doc, "f2", "b1")).toEqual(["f3", "f4", "f6"]);
    expect(laterUsesOfBody(doc, "f4", "b2")).toEqual(["f5", "f6"]);
    expect(laterUsesOfBody(doc, "f6", "b1")).toEqual([]);
    expect(laterUsesOfBody(doc, "f99", "b1")).toEqual([]);
  });

  it("a region of a sketch on a body face is joined to that body; a sketch on an origin plane still makes a new body", () => {
    const doc = faceSketchDocument(faceDisc(), { region: "c5" });
    expect(sketchFaceBody(doc, "f5")).toBe("b1");
    expect(sketchFaceBody(doc, "f1")).toBeNull();
    expect(sketchFaceBody(doc, "f99")).toBeNull();
    expect(defaultExtrudeOperation({ kind: "profile", profile: { sketch: "f5", region: "c5" } }, doc)).toEqual({ operation: "join", target: "b1" });
    expect(defaultExtrudeOperation({ kind: "profile", profile: { sketch: "f1", region: "l1,l2,l3,l4" } }, doc)).toEqual({ operation: "newBody" });
    // Without the document nothing tells where the sketch lies: a new body, as before.
    expect(defaultExtrudeOperation({ kind: "profile", profile: { sketch: "f5", region: "c5" } })).toEqual({ operation: "newBody" });
  });

  it("counts a sketch on a face of the body as a later use of it", () => {
    const doc = faceSketchDocument(faceDisc(), { region: "c5" });
    expect(laterUsesOfBody(doc, "f2", "b1")).toEqual(["f5", "f6"]);
    expect(laterUsesOfBody(doc, "f5", "b1")).toEqual(["f6"]);
    expect(documentProblems(doc)).toEqual([]);
  });
});

describe("the bodies a step is offered, by space", () => {
  // h1 (b1, with h2: b2 in it) is placed, b4 lies in h4 and b5 in the top component, which share the space of the document.
  const doc = occurrenceBase();

  it("are those of the space the step is in", () => {
    const after = { ...doc, timeline: [...doc.timeline, { ...doc.timeline[0]!, id: "f9", component: "h2" }, { ...doc.timeline[0]!, id: "f10", component: "root" }] };
    expect(bodiesBefore(after, "f9", "root")).toEqual(["b1", "b2"]);
    expect(bodiesBefore(after, "f10", "h1")).toEqual(["b4", "b5"]);
  });

  it("are for a new step those of the component it goes to", () => {
    expect(bodiesBefore(doc, null, "h1")).toEqual(["b1", "b2"]);
    expect(bodiesBefore(doc, null, "h2")).toEqual(["b1", "b2"]);
    expect(bodiesBefore(doc, null, "h3")).toEqual([]);
    expect(bodiesBefore(doc, null, "h4")).toEqual(["b4", "b5"]);
    expect(bodiesBefore(doc, null, null)).toEqual(["b4", "b5"]);
    expect(facePlaneRefusal(doc, null, { body: "b4", face: "f4:end" }, "h1")).toBe("bodyNotBefore");
    expect(facePlaneRefusal(doc, null, { body: "b4", face: "f4:end" }, "root")).toBeNull();
  });

  it("are all of them without occurrences, whatever the component", () => {
    const { occurrences: _none, ...plain } = doc;
    for (const component of ["root", "h1", "h3", null]) expect(bodiesBefore(plain, null, component)).toEqual(["b1", "b2", "b4", "b5"]);
  });
});
