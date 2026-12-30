// Which lines of a body show what a dimension is attached to, told from the triangles of the display alone.
import { describe, expect, it } from "vitest";
import type { DrawingAnchor } from "../../../app/src/document/types.ts";
import { commonFaces, linesOfAnchor } from "../../../app/src/drawing/seen-anchors.ts";

type Body = NonNullable<Parameters<typeof linesOfAnchor>[0]>;

const CORNERS = 48;
/** A plate with round holes, `at0` its lower left corner. Every rim belongs to the wall of its hole and to the top or the bottom; a corner of the plate to one of both. */
function plate(holes: number, at0 = 0): Body {
  const positions: number[] = [], indices: number[] = [], triangleFace: number[] = [], edgePoints: number[] = [];
  const faces = [{ name: "top", surface: "plane" }, { name: "bottom", surface: "plane" }], edges: object[] = [];
  const triangle = (face: number, corners: readonly (readonly [number, number, number])[]) => {
    for (const corner of corners) indices.push(positions.push(...corner) / 3 - 1);
    triangleFace.push(face);
  };
  for (let hole = 0; hole < holes; hole++) {
    const wall = faces.push({ name: `wall${hole}`, surface: "cylinder" }) - 1, x = at0 + 5 + (hole % 100) * 10, y = 5 + Math.floor(hole / 100) * 10;
    for (const z of [0, 5]) {
      const rim = Array.from({ length: CORNERS + 1 }, (_, i) => {
        const angle = (2 * Math.PI * (i % CORNERS)) / CORNERS;
        return [Math.fround(x + 3 * Math.cos(angle)), Math.fround(y + 3 * Math.sin(angle)), z] as const;
      });
      edges.push({ name: `rim${hole}-${z}`, curve: "circle", pointStart: edgePoints.length / 3, pointCount: rim.length });
      edgePoints.push(...rim.flat());
      for (let i = 0; i < CORNERS; i++) for (const face of [wall, z ? 0 : 1]) triangle(face, [rim[i]!, rim[i + 1]!, [x, y, z]]);
    }
  }
  triangle(0, [[at0, 0, 5], [at0 + 1, 0, 5], [at0, 1, 5]]);
  triangle(1, [[at0, 0, 0], [at0 + 1, 0, 0], [at0, 1, 0]]);
  return {
    faces, edges, vertices: [{ name: "corner", point: { x: at0, y: 0, z: 5 } }],
    mesh: { positions: new Float32Array(positions), indices: new Uint32Array(indices), triangleFace: new Uint32Array(triangleFace), edgePoints: new Float32Array(edgePoints) },
  } as unknown as Body;
}

const at = { body: "b1" };
const wall = (hole: number): DrawingAnchor => ({ kind: "face", at, face: `wall${hole}` });
const rim = (hole: number, z: number): DrawingAnchor => ({ kind: "edge", at, edge: `rim${hole}-${z}` });
const CORNER: DrawingAnchor = { kind: "vertex", at, vertex: "corner" };
const sorted = (names: ReadonlySet<string> | undefined) => [...(names ?? [])].sort();

describe("the lines that show what a dimension is attached to", () => {
  it("of a hole are its wall and both of its rims, from whichever of them it is measured", () => {
    const body = plate(3);
    for (const anchor of [wall(1), rim(1, 0), rim(1, 5)]) expect(sorted(linesOfAnchor(body, anchor)?.own)).toEqual(["rim1-0", "rim1-5", "wall1"]);
    expect(commonFaces(body, rim(1, 5), rim(2, 5))).toEqual(["top"]);
    expect(commonFaces(body, rim(1, 0), rim(1, 5))).toEqual(["wall1"]);
    expect(commonFaces(body, rim(1, 0), rim(2, 5))).toEqual([]);
  });

  // At -0.1 the point of the engine is not the same number as the one of the display, and at -0 the two zeros are.
  it.each([0, -0, -0.1])("of a corner at %s are those of the faces around it", (at0) => {
    const found = linesOfAnchor(plate(2, at0), CORNER)!;
    expect([sorted(found.own), sorted(found.beside)]).toEqual([[], ["rim0-5", "rim1-5", "top"]]);
  });

  it("are found at once in a plate with thousands of holes", () => {
    const body = plate(4000), before = performance.now();
    expect(sorted(linesOfAnchor(body, wall(3999))?.own)).toEqual(["rim3999-0", "rim3999-5", "wall3999"]);
    expect(performance.now() - before).toBeLessThan(1000);
  });
});
