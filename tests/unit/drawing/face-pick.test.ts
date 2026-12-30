// The face whose thickness one click writes: only a flat face that the view shows flat and in front.
import { describe, expect, it } from "vitest";
import type { DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import type { ShownEntry } from "../../../app/src/drawing/shown.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { faceUnder, facesSeen } from "../../../app/src/screens/main/drawing/small/face-pick.ts";

const view: DrawingView = { id: "z3", kind: "top", shown: [], omitted: [], sight: [] };
const up: Vec3 = { x: 0, y: 0, z: 1 };

/** Squares parallel to the ground, each two triangles and one face. */
function body(id: string, squares: readonly { x: number; z: number; normal?: Vec3; name: string }[]): BodyView {
  const positions: number[] = [], indices: number[] = [], triangleFace: number[] = [];
  squares.forEach((s, face) => {
    const n = positions.length / 3;
    positions.push(s.x, 0, s.z, s.x + 10, 0, s.z, s.x + 10, 10, s.z, s.x, 10, s.z);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    triangleFace.push(face, face);
  });
  // The point of a plane need not lie on the face.
  const faces = squares.map((s) => ({ name: s.name, plane: { point: { x: -500, y: -500, z: s.z }, normal: s.normal ?? up } }));
  return { id, faces, mesh: { positions, indices, triangleFace } } as unknown as BodyView;
}

const shown = (id: string): ShownEntry => ({ body: id, path: [], name: id });

describe("face under a place of a view", () => {
  it("takes the flat face that lies in front", () => {
    const bodies = [body("b1", [{ x: 0, z: 0, name: "low" }]), body("b2", [{ x: 0, z: 19, name: "high" }])];
    expect(faceUnder(view, [shown("b1"), shown("b2")], bodies, { u: 3, v: 3 })).toEqual({ at: { body: "b2" }, face: "high" });
  });

  it("looks through a body this view leaves out, by mouse and by keyboard", () => {
    const bodies = [body("b1", [{ x: 0, z: 0, name: "low" }]), body("b2", [{ x: 0, z: 19, name: "high" }])], both = [shown("b1"), shown("b2")];
    const without: DrawingView = { ...view, omitted: [{ kind: "body", at: { body: "b2" } }] };
    expect(faceUnder(without, both, bodies, { u: 3, v: 3 })).toEqual({ at: { body: "b1" }, face: "low" });
    expect(facesSeen(without, both, bodies).map((f) => f.face)).toEqual(["low"]);
    expect(facesSeen(view, both, bodies).map((f) => f.face)).toEqual(["high"]);
  });

  it("finds nothing beside the body, on a slanted face, or in a picture", () => {
    const slanted = body("b1", [{ x: 0, z: 0, name: "f", normal: { x: 0.6, y: 0, z: 0.8 } }]);
    expect(faceUnder(view, [shown("b1")], [slanted], { u: 3, v: 3 })).toBeNull();
    const flat = body("b1", [{ x: 0, z: 0, name: "f" }]);
    expect(faceUnder(view, [shown("b1")], [flat], { u: 30, v: 3 })).toBeNull();
    expect(faceUnder({ ...view, kind: "pictorial" }, [shown("b1")], [flat], { u: 3, v: 3 })).toBeNull();
  });

  it("offers the keyboard only the faces that are seen", () => {
    const stacked = body("b1", [{ x: 0, z: 0, name: "covered" }, { x: 0, z: 5, name: "top" }, { x: 20, z: 0, name: "beside" }]);
    expect(facesSeen(view, [shown("b1")], [stacked]).map((f) => f.face)).toEqual(["top", "beside"]);
  });
});
