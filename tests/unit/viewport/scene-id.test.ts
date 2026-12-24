// The ids of the 3D view (viewport/scene-id.ts): the id of the document and the way to the place, put together and taken apart, and the one thing that matters
// most about them: none of them gets into a step, a command or the document. The compiler refuses it (the lines marked below must be errors, or the type check
// of the tests fails), and the check of a document refuses the text of one.
import { describe, expect, it } from "vitest";
import { bodiesBefore } from "../../../app/src/document/extrude-input.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { documentIdOf, documentRefOf, namesPlace, pathOfRef, sceneIdOf, sceneRefOf, type SceneRef } from "../../../app/src/viewport/scene-id.ts";
import { occurrenceBase } from "../../fixtures/engine/occurrence-cases.ts";

const REFS: EntityRef[] = [
  { kind: "body", bodyId: "b12" },
  { kind: "face", bodyId: "b12", faceId: 3 },
  { kind: "edge", bodyId: "b12", edgeId: 4 },
  { kind: "vertex", bodyId: "b12", vertexId: 5 },
  { kind: "component", componentId: "h2" },
  { kind: "construction", stepId: "f3:xy" },
  { kind: "sketch", sketchId: "f1", entityId: 2 },
];

describe("scene ids", () => {
  it("are the id of the document where nothing is placed, and name the way to the place otherwise", () => {
    expect(sceneIdOf("b12", "")).toBe("b12");
    expect(sceneIdOf("b12", "i7/i3")).toBe("b12@i7/i3");
    expect(sceneIdOf("f3:xy", "i7")).toBe("f3@i7:xy");
  });

  it.each(["b12", "h2", "f3", "f3:xy"])("%s comes back with its place", (id) => {
    for (const path of ["", "i7", "i7/i3/i9"]) expect(documentIdOf(sceneIdOf(id, path))).toEqual({ id, path });
  });

  it("the origin is there once, at the place the view works in", () => {
    for (const id of ["origin", "origin:x", "origin:xy"]) expect(sceneIdOf(id, "i7")).toBe(id);
  });

  it("a reference of every kind goes to a place and back", () => {
    for (const ref of REFS) {
      for (const path of ["", "i7/i3"]) {
        const there = sceneRefOf(ref, path);
        expect(documentRefOf(there)).toEqual(ref);
        expect(pathOfRef(there)).toBe(path);
      }
    }
    const plane: EntityRef = { kind: "plane", plane: "xy" };
    expect(sceneRefOf(plane, "i7")).toBe(plane);
    expect(pathOfRef(plane as SceneRef)).toBe("");
  });

  it("no id of a document has the form of one", () => {
    expect(namesPlace("b12")).toBe(false);
    expect(namesPlace("f3:xy")).toBe(false);
    expect(namesPlace(sceneIdOf("f3:xy", "i7") as unknown as string)).toBe(true);
    const doc = occurrenceBase();
    const named = sceneIdOf("b1", "i1") as unknown as string;
    expect(documentProblems(doc)).toEqual([]);
    const body = structuredClone(doc);
    body.components[1]!.bodies[0]!.id = named;
    expect(documentProblems(body)).not.toEqual([]);
    const step = structuredClone(doc);
    (step.timeline[0] as { body: string }).body = named;
    expect(documentProblems(step)).not.toEqual([]);
  });

  it("the compiler takes none for an id of the document", () => {
    const id = sceneIdOf("b1", "i1");
    const ref = sceneRefOf({ kind: "body", bodyId: "b1" }, "i1");
    // @ts-expect-error a scene id is no id of the document
    const text: string = id;
    // @ts-expect-error nor does a reference of the view pass for one of the document
    const named: EntityRef = ref;
    // @ts-expect-error a step asks with ids of the document
    const offered = bodiesBefore(occurrenceBase(), id, null);
    expect([text, named, offered]).toHaveLength(3);
  });
});
