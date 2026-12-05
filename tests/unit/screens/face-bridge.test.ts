// Faces of bodies as the input of the extrude command: finding a face by its persistent name, whether any flat face exists, and the
// one drag arrow of a face extrusion.
import { describe, expect, it } from "vitest";
import { faceByName, faceHandle, faceReferenceOf, hasPlanarFace, inputFacePlane, type FaceBody } from "../../../app/src/screens/main/profile-bridge.ts";

const top = { name: "f1:end", plane: { point: { x: 1, y: 2, z: 5 }, normal: { x: 0, y: 0, z: 1 } } };
const side = { name: "f1:side:l2" };
const bodies: FaceBody[] = [
  { id: "b1", preview: false, faces: [side, top] },
  { id: "b1", preview: true, faces: [{ name: "f1:end", plane: { point: { x: 9, y: 9, z: 9 }, normal: { x: 1, y: 0, z: 0 } } }] },
];

describe("faceByName", () => {
  it("finds the face in the committed body by name: its index for the view and its plane", () => {
    expect(faceByName(bodies, { body: "b1", face: "f1:end" })).toEqual({ faceId: 1, plane: top.plane });
    expect(faceByName(bodies, { body: "b1", face: "f1:side:l2" })).toEqual({ faceId: 0, plane: undefined });
  });

  it("is null for a face or a body that is not there (the preview body does not count)", () => {
    expect(faceByName(bodies, { body: "b1", face: "gone" })).toBeNull();
    expect(faceByName(bodies, { body: "b2", face: "f1:end" })).toBeNull();
    expect(faceByName([bodies[1]!], { body: "b1", face: "f1:end" })).toBeNull();
  });
});

describe("hasPlanarFace", () => {
  it("is true when a committed body has a flat face, false for curved faces only, no body or a preview only", () => {
    expect(hasPlanarFace(bodies)).toBe(true);
    expect(hasPlanarFace([{ id: "b1", preview: false, faces: [side] }])).toBe(false);
    expect(hasPlanarFace([])).toBe(false);
    expect(hasPlanarFace([bodies[1]!])).toBe(false);
  });
});

describe("faceHandle", () => {
  it("one arrow at the face\x27s point along its outward normal, with the signed distance", () => {
    expect(faceHandle(top.plane, 12, false)).toEqual({ origin: [1, 2, 5], direction: [0, 0, 1], distance: 12 });
    expect(faceHandle(top.plane, -4, false).distance).toBe(-4);
  });

  it("symmetric: the half of the total thickness", () => {
    expect(faceHandle(top.plane, 10, true).distance).toBe(5);
    expect(faceHandle(top.plane, -10, true).distance).toBe(5);
  });
});

describe("inputFacePlane", () => {
  const before = { point: { x: 0, y: 0, z: 10 }, normal: { x: 0, y: 0, z: 1 } };

  it("a plane the editor reports wins: an existing join whose input face the step consumed still gets its arrow", () => {
    // The committed body no longer has that face (the join merged it away).
    expect(faceByName(bodies, { body: "b1", face: "f2:end" })).toBeNull();
    expect(inputFacePlane(before, bodies, { body: "b1", face: "f2:end" })).toEqual(before);
    expect(faceHandle(inputFacePlane(before, bodies, { body: "b1", face: "f2:end" })!, 5, false)).toEqual({ origin: [0, 0, 10], direction: [0, 0, 1], distance: 5 });
  });

  it("without a reported plane the face on the current body is used, and without either there is no arrow", () => {
    expect(inputFacePlane(null, bodies, { body: "b1", face: "f1:end" })).toEqual(top.plane);
    expect(inputFacePlane(null, bodies, { body: "b1", face: "gone" })).toBeNull();
    expect(inputFacePlane(null, bodies, null)).toBeNull();
  });
});

describe("faces named by their shorter reference name", () => {
  // The top of the box was cut by a later step: of its two pieces only the left one is left, which the engine also names f2:end.
  const piece = { name: "f2:end#1", refName: "f2:end", plane: top.plane };
  const flat = { name: "f2:start", plane: { point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: -1 } } };
  const shown: FaceBody[] = [
    { id: "b1", preview: false, faces: [flat, piece, { name: "f2:side:l1" }] },
    { id: "b1", preview: true, faces: [{ name: "f2:end", plane: top.plane }] },
  ];

  it("faceByName finds a face by its own name or by its reference name, in the committed body only", () => {
    expect(faceByName(shown, { body: "b1", face: "f2:end#1" })).toEqual({ faceId: 1, plane: top.plane });
    expect(faceByName(shown, { body: "b1", face: "f2:end" })).toEqual({ faceId: 1, plane: top.plane });
    expect(faceByName([shown[1]!], { body: "b1", face: "f2:end" })).toBeNull();
    // A name that is neither is not guessed from a similar one.
    expect(faceByName(shown, { body: "b1", face: "f2:end#2" })).toBeNull();
    expect(faceByName(shown, { body: "b1", face: "f2:en" })).toBeNull();
  });

  it("the arrow of a stored reference name stands on the face it names", () => {
    expect(inputFacePlane(null, shown, { body: "b1", face: "f2:end" })).toEqual(top.plane);
  });

  it("a picked face is stored by its reference name where it has one, else by its persistent name", () => {
    expect(faceReferenceOf(shown, "b1", 1)).toEqual({ name: "f2:end", plane: top.plane });
    expect(faceReferenceOf(shown, "b1", 0)).toEqual({ name: "f2:start", plane: flat.plane });
    expect(faceReferenceOf(shown, "b1", 2)).toEqual({ name: "f2:side:l1" });
  });

  it("a face of a preview body, an unknown body or an index that is not there has no reference", () => {
    expect(faceReferenceOf([shown[1]!], "b1", 0)).toBeUndefined();
    expect(faceReferenceOf(shown, "b9", 0)).toBeUndefined();
    expect(faceReferenceOf(shown, "b1", 7)).toBeUndefined();
  });

  it("a model without pieces stores the persistent name as it always did", () => {
    expect(faceReferenceOf(bodies, "b1", 1)).toEqual({ name: "f1:end", plane: top.plane });
    expect(faceReferenceOf(bodies, "b1", 0)).toEqual({ name: "f1:side:l2" });
  });
});
