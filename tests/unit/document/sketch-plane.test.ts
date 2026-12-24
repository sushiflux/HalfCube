// The frame of a sketch on a body face: the app's rule against the cases the engine's unit tests read too (one table, so both sides
// keep the same up rule), plus what the document can tell about a face plane before the engine is asked.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { stepOfName } from "../../../app/src/document/kinds/geom-ref.ts";
import {
  bodyFacePlane,
  constructionPlaneRef,
  copiedSketchPlane,
  defaultSketchUp,
  facePlaneRefusal,
  faceSketchFrame,
  faceStepOf,
  isOriginPlane,
  planeBody,
  planeConstructionStep,
  planeKey,
  planeNeedsFrame,
  planeNeeds,
  planeRefs,
  sketchPlaneBody,
  sketchPlaneProblems,
  usableUp,
} from "../../../app/src/document/sketch-plane.ts";
import type { BodyFaceRef, Feature, PlaneRef, SketchFeature, Vec3 } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { document, faceDisc, faceJoinDocument, faceSketchDocument, rectangle, topFacePlane } from "../../fixtures/engine/cases.ts";
import { fixtureDir } from "../../fixtures/engine/recording.ts";

interface FrameCase {
  name: string;
  point: Vec3;
  normal: Vec3;
  up: Vec3;
  turned: boolean;
  frame: { origin: Vec3; u: Vec3; v: Vec3; normal: Vec3 };
}
interface Table {
  tolerance: number;
  defaultUp: { name: string; normal: Vec3; up: Vec3 }[];
  frames: FrameCase[];
}

const table = JSON.parse(readFileSync(join(fixtureDir, "face-sketch-frames.json"), "utf8")) as Table;

function expectVec(actual: Vec3, expected: Vec3, what: string): void {
  for (const k of ["x", "y", "z"] as const) {
    expect(Math.abs(actual[k] - expected[k]), `${what}.${k}: ${actual[k]} vs ${expected[k]}`).toBeLessThanOrEqual(table.tolerance);
  }
}

describe("the shared table of face sketch frames", () => {
  it("has cases on both lists", () => {
    expect(table.defaultUp.length).toBeGreaterThan(4);
    expect(table.frames.length).toBeGreaterThan(4);
    expect(table.frames.some((c) => c.turned)).toBe(true);
  });

  for (const c of table.defaultUp) {
    it(`default up: ${c.name}`, () => {
      const up = defaultSketchUp(c.normal);
      expectVec(up, c.up, "up");
      expect(Math.hypot(up.x, up.y, up.z)).toBeCloseTo(1, 12);
    });
  }

  for (const c of table.frames) {
    it(`frame: ${c.name}`, () => {
      const { frame, turned } = faceSketchFrame(c.point, c.normal, c.up);
      expect(turned).toBe(c.turned);
      expectVec(frame.origin, c.frame.origin, "origin");
      expectVec(frame.u, c.frame.u, "u");
      expectVec(frame.v, c.frame.v, "v");
      expectVec(frame.normal, c.frame.normal, "normal");
    });
  }

  it("refuses a normal or an up direction of 0", () => {
    expect(() => defaultSketchUp({ x: 0, y: 0, z: 0 })).toThrow(RangeError);
    expect(() => faceSketchFrame({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 }, { x: 0, y: 0, z: 0 })).toThrow(RangeError);
  });
});

describe("the plane of a sketch on a body face", () => {
  it("stores the face and the up direction of the rule for a new sketch", () => {
    expect(bodyFacePlane({ body: "b1", face: "f2:end" }, { x: 0, y: 0, z: 1 })).toEqual(topFacePlane);
    expect(sketchPlaneBody(topFacePlane)).toBe("b1");
    expect(sketchPlaneBody({ kind: "originPlane", plane: "xy" })).toBeNull();
  });

  it("reads the step that made a face from its name", () => {
    expect(faceStepOf("f2:end")).toBe("f2");
    expect(faceStepOf("f14:side:f12:end:l7")).toBe("f14");
    expect(faceStepOf("f3")).toBe("f3");
  });

  it("refuses a body or a face that is made at or after the sketch step", () => {
    const doc = faceJoinDocument(); // f1 sketch, f2 box b1, f3 join on the top face
    expect(facePlaneRefusal(doc, null, { body: "b1", face: "f2:end" }, null)).toBeNull();
    expect(facePlaneRefusal(doc, null, { body: "b1", face: "f3:end" }, null)).toBeNull();
    expect(facePlaneRefusal(doc, "f3", { body: "b1", face: "f3:end" }, null)).toBe("faceNotBefore");
    expect(facePlaneRefusal(doc, "f2", { body: "b1", face: "f2:end" }, null)).toBe("bodyNotBefore");
    expect(facePlaneRefusal(doc, null, { body: "b9", face: "f2:end" }, null)).toBe("bodyNotBefore");
  });

  it("finds a sketch plane that names a later body or an up direction of 0, also through the document check", () => {
    expect(sketchPlaneProblems(faceSketchDocument(faceDisc()))).toEqual([]);
    const doc = faceSketchDocument(faceDisc());
    const sketch = doc.timeline.find((f) => f.id === "f5") as SketchFeature;
    const bad: SketchFeature = { ...sketch, plane: { kind: "bodyFace", face: { body: "b9", face: "f2:end" }, up: { x: 0, y: 0, z: 0 } } };
    const broken = { ...doc, timeline: doc.timeline.map((f) => (f.id === "f5" ? bad : f)) };
    const problems = sketchPlaneProblems(broken);
    expect(problems).toHaveLength(2);
    expect(problems[0]).toMatch(/^document\.timeline\[2\]\.plane\.face\.body \(f5\) names the body "b9"/);
    expect(problems[1]).toMatch(/^document\.timeline\[2\]\.plane\.up \(f5\) must be a finite direction other than 0/);
    expect(documentProblems(broken).join("\n")).toContain("plane.face.body (f5)");
  });
});

describe("the plane of a new sketch where an existing sketch lies (copiedSketchPlane)", () => {
  const face = { body: "b1", face: "f2:end" };
  it("an origin plane is taken as it is; the face check is not asked", () => {
    expect(copiedSketchPlane({ kind: "originPlane", plane: "xz" }, () => { throw new Error("not asked"); })).toEqual({ kind: "originPlane", plane: "xz" });
  });

  it("a body face is checked, but keeps the up direction the existing sketch stores (the default rule would give +Y here)", () => {
    const asked: unknown[] = [];
    const out = copiedSketchPlane({ kind: "bodyFace", face, up: { x: 1, y: 0, z: 0 } }, (f) => {
      asked.push(f);
      return bodyFacePlane(f, { x: 0, y: 0, z: 1 });
    });
    expect(asked).toEqual([face]);
    expect(out).toEqual({ kind: "bodyFace", face, up: { x: 1, y: 0, z: 0 } });
  });

  it("a face that cannot carry a sketch any more throws what the check throws", () => {
    expect(() => copiedSketchPlane({ kind: "bodyFace", face, up: { x: 0, y: 1, z: 0 } }, () => { throw new Error("face_not_found"); })).toThrow("face_not_found");
  });
});

// The plane of a step is an origin plane, a face of a body or the plane of a construction step. Everything that tells them apart is asked
// here, in one place: where the frame comes from, which steps the plane needs, what it is called, when two planes are the same.
describe("the plane helpers (origin plane, body face, construction plane)", () => {
  const origin: PlaneRef = { kind: "originPlane", plane: "xz" };
  const face: PlaneRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } };
  const construction: PlaneRef = { kind: "construction", step: "f7", up: { x: 0, y: 0, z: 1 } };
  const creator = (body: string) => (body === "b1" ? "f2" : undefined);

  it("an origin plane has a fixed frame; a face and a construction plane have the one the engine works out at every rebuild", () => {
    expect(isOriginPlane(origin)).toBe(true);
    expect(isOriginPlane(face)).toBe(false);
    expect(isOriginPlane(construction)).toBe(false);
    expect([origin, face, construction].map(planeNeedsFrame)).toEqual([false, true, true]);
  });

  it("names the body of a face and the step of a construction plane, and nothing for the others", () => {
    expect([origin, face, construction].map(planeBody)).toEqual([null, "b1", null]);
    expect([origin, face, construction].map(planeConstructionStep)).toEqual([null, null, "f7"]);
    expect([origin, face, construction].map(sketchPlaneBody)).toEqual([null, "b1", null]);
  });

  it("needs the step that makes the body and the step the face's name starts with, or the construction step, or nothing", () => {
    expect(planeNeeds(origin, creator)).toEqual([]);
    expect(planeNeeds(face, creator)).toEqual(["f2", "f2"]);
    expect(planeNeeds(construction, creator)).toEqual(["f7"]);
    expect(planeRefs(origin)).toEqual([]);
    expect(planeRefs(face)).toEqual(["b1", "f2:end"]);
    expect(planeRefs(construction)).toEqual(["f7"]);
  });

  it("tells equal planes from different ones by a key: same plane and up direction, the same key", () => {
    expect(planeKey(origin)).toBe("origin:xz");
    expect(planeKey(face)).toBe(planeKey({ ...face, face: { ...(face as { face: BodyFaceRef }).face } }));
    expect(planeKey(face)).not.toBe(planeKey({ ...face, up: { x: 1, y: 0, z: 0 } }));
    expect(planeKey(construction)).not.toBe(planeKey({ ...construction, step: "f8" }));
    expect(planeKey(construction)).not.toBe(planeKey(face));
  });

  it("a plane of a new step on a construction plane copies its step and up direction, not the object", () => {
    const made = constructionPlaneRef("f7", { x: 0, y: 0, z: 1 });
    expect(made).toEqual(construction);
    expect((made as { up: Vec3 }).up).not.toBe((construction as { up: Vec3 }).up);
  });

  it("a sketch copied from a sketch on a construction plane lies on the same plane, with no face check asked", () => {
    const out = copiedSketchPlane(construction, () => {
      throw new Error("not asked");
    });
    expect(out).toEqual(construction);
    expect((out as { up: Vec3 }).up).not.toBe((construction as { up: Vec3 }).up);
  });

  it("an up direction can be used when it is finite and not 0", () => {
    expect(usableUp({ x: 0, y: 1, z: 0 })).toBe(true);
    expect(usableUp({ x: 0, y: 0, z: 0 })).toBe(false);
    expect(usableUp({ x: Number.NaN, y: 1, z: 0 })).toBe(false);
    expect(usableUp({ x: Infinity, y: 0, z: 0 })).toBe(false);
  });

  it("the face step is read from the persistent name through the one function", () => {
    expect(faceStepOf("f12:side:l7")).toBe("f12");
    expect(stepOfName("f12:side:l7")).toBe("f12");
    expect(faceStepOf("f12")).toBe("f12");
  });

  describe("the document check of a sketch on a construction plane", () => {
    const planeStep: Feature = { id: "f7", type: "constructionPlane", name: "Ebene1", component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } } };
    const sketchOn = (plane: PlaneRef): SketchFeature => ({ id: "f8", type: "sketch", name: "Skizze3", component: "root", visible: true, plane, sketch: { points: [], lines: [], circles: [], constraints: [] } });

    it("accepts a construction plane that comes before the sketch", () => {
      const doc = document(rectangle(3));
      expect(sketchPlaneProblems({ ...doc, timeline: [...doc.timeline, planeStep, sketchOn(construction)] })).toEqual([]);
    });

    it("refuses one that comes after it, one that is no construction plane, and an up direction of 0", () => {
      const doc = document(rectangle(3));
      expect(sketchPlaneProblems({ ...doc, timeline: [...doc.timeline, sketchOn(construction), planeStep] })).toEqual([
        `document.timeline[2].plane.step (f8) refers to "f7", which is no constructionPlane step earlier in the timeline.`,
      ]);
      expect(sketchPlaneProblems({ ...doc, timeline: [...doc.timeline, sketchOn({ kind: "construction", step: "f1", up: { x: 0, y: 0, z: 1 } })] })).toEqual([
        `document.timeline[2].plane.step (f8) refers to "f1", which is no constructionPlane step earlier in the timeline.`,
      ]);
      expect(sketchPlaneProblems({ ...doc, timeline: [...doc.timeline, planeStep, sketchOn({ ...construction, up: { x: 0, y: 0, z: 0 } })] })).toEqual([
        `document.timeline[3].plane.up (f8) must be a finite direction other than 0, got (0, 0, 0).`,
      ]);
    });
  });
});
