// Which slanted face lies under a place of a view: as an area, or as a line where the view sees it from its edge.
import { describe, expect, it } from "vitest";
import type { DrawingView, Vec3 } from "../../../app/src/document/types.ts";
import type { ShownEntry } from "../../../app/src/drawing/shown.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { seekSpot, slantedOf, slantedUnder, spotOn } from "../../../app/src/screens/main/drawing/views/slanted-pick.ts";

const view = (kind: DrawingView["kind"], more: Partial<DrawingView> = {}): DrawingView => ({ id: "z1", kind, shown: [], omitted: [], sight: [], ...more });
const s = Math.SQRT1_2;

type Quad = { name: string; normal: Vec3; corners: readonly (readonly [number, number, number])[] };
function body(id: string, quads: readonly Quad[]): BodyView {
  const positions = quads.flatMap((q) => q.corners.flat()), indices = quads.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((n) => 4 * i + n));
  const faces = quads.map((q) => ({ name: q.name, plane: { point: { x: 0, y: 0, z: 0 }, normal: q.normal } }));
  return { id, faces, mesh: { positions, indices, triangleFace: quads.flatMap((_, i) => [i, i]) } } as unknown as BodyView;
}
/** A roof side rising towards the back over x 0..10, y 0..10, z 0..10: it looks up and to the front. */
const slope: Quad = { name: "slope", normal: { x: 0, y: -s, z: s }, corners: [[0, 0, 0], [10, 0, 0], [10, 10, 10], [0, 10, 10]] };
const lid = (z: number, to: number): Quad => ({ name: "lid", normal: { x: 0, y: 0, z: 1 }, corners: [[0, 0, z], [to, 0, z], [to, 10, z], [0, 10, z]] });
const shown = (id: string, more: Partial<ShownEntry> = {}): ShownEntry => ({ body: id, path: [], name: id, ...more });

describe("slanted face under a place", () => {
  it("is taken as an area from above and from the front", () => {
    for (const kind of ["top", "front"] as const) {
      const of = slantedOf(view(kind), [shown("b1")], [body("b1", [slope, lid(0, 10)])]);
      expect(of.faces.map((f) => [f.face, f.edgeOn])).toEqual([["slope", false]]);
      expect(slantedUnder(of, { u: 5, v: 5 }, 1)).toMatchObject({ face: "slope", at: { body: "b1" }, view: "z1" });
      expect(slantedUnder(of, { u: 15, v: 5 }, 1)).toBeNull();
      expect(slantedUnder(of, spotOn(of, of.faces[0]!)!, 1)).toBe(of.faces[0]);
    }
  });
  it("is taken as a line from the side, only near to it", () => {
    const of = slantedOf(view("left"), [shown("b1")], [body("b1", [slope])]);
    const [face] = of.faces;
    expect(face).toMatchObject({ face: "slope", edgeOn: true });
    const spot = spotOn(of, face!)!;
    expect(slantedUnder(of, spot, 0.5)).toBe(face);
    expect(slantedUnder(of, { u: spot.u, v: spot.v + 3 }, 0.5)).toBeNull();
  });
  it("is not offered from behind", () => {
    for (const kind of ["bottom", "back"] as const) expect(slantedOf(view(kind), [shown("b1")], [body("b1", [slope])]).faces).toEqual([]);
  });
  it("is hidden by what stands in front", () => {
    const of = slantedOf(view("top"), [shown("b1"), shown("b2")], [body("b1", [slope]), body("b2", [lid(20, 6)])]);
    expect(slantedUnder(of, { u: 3, v: 5 }, 1)).toBeNull();
    expect(slantedUnder(of, { u: 8, v: 5 }, 1)?.face).toBe("slope");
  });
  it("counts how the part stands, not how it was made", () => {
    // Turned by 45° about x the slope lies flat; the lid stands slanted instead.
    const place = { move: { x: 0, y: 0, z: 0 }, turn: { x: -Math.sin(Math.PI / 8), y: 0, z: 0, w: Math.cos(Math.PI / 8) } };
    const of = slantedOf(view("top"), [shown("b1", { place })], [body("b1", [slope, lid(0, 10)])]);
    expect(of.faces.map((f) => f.face)).toEqual(["lid"]);
  });
  it("leaves out bodies the view omits and views that are shortened or not straight", () => {
    const b = [body("b1", [slope])];
    expect(slantedOf(view("top", { omitted: [{ kind: "body", at: { body: "b1" } }] }), [shown("b1")], b).faces).toEqual([]);
    expect(slantedOf(view("top", { shorten: { axis: "horizontal", low: 1, high: 1 } }), [shown("b1")], b).faces).toEqual([]);
    expect(slantedOf(view("pictorial"), [shown("b1")], b).faces).toEqual([]);
  });
});

describe("walking the slanted faces with the keyboard", () => {
  // Four roof sides in a row; a lid high above the second and the third covers them.
  const moved = (i: number) => shown("b1", { path: [`k${i}`], place: { move: { x: 20 * i, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } });
  const cover: Quad = { name: "lid", normal: { x: 0, y: 0, z: 1 }, corners: [[19, -1, 30], [51, -1, 30], [51, 11, 30], [19, 11, 30]] };
  const covered = () => {
    const of = slantedOf(view("top"), [moved(0), moved(1), moved(2), moved(3), shown("b2")], [body("b1", [slope]), body("b2", [cover])]);
    return of.faces.map((face) => ({ of, face }));
  };
  const never = () => false;

  it("goes round both ways and passes what is covered", () => {
    const stops = covered();
    expect(stops).toHaveLength(4);
    expect(seekSpot(stops, 0, 1, 4, never)).toMatchObject({ found: 0 });
    expect(seekSpot(stops, 1, 1, 4, never)).toMatchObject({ found: 3 });
    expect(seekSpot(stops, 2, -1, 4, never)).toMatchObject({ found: 0 });
    const found = seekSpot(stops, 3, 1, 4, never) as { spot: { u: number; v: number } };
    expect(slantedUnder(stops[3]!.of, found.spot, 1e-6)).toBe(stops[3]!.face);
  });
  it("gives up for now and goes on where it stopped", () => {
    const stops = covered(), always = () => true;
    expect(seekSpot(stops, 1, 1, 4, always)).toEqual({ next: 2, left: 3 });
    expect(seekSpot(stops, 2, 1, 3, always)).toEqual({ next: 3, left: 2 });
    expect(seekSpot(stops, 3, 1, 2, always)).toMatchObject({ found: 3 });
  });
  it("says when no face has a place", () => {
    const stops = covered().slice(1, 3);
    expect(seekSpot(stops, 0, 1, 2, never)).toBeNull();
    expect(seekSpot(stops, 1, -1, 2, never)).toBeNull();
    expect(seekSpot([], 0, 1, 0, never)).toBeNull();
  });
  it("reads the triangles of a body only where a place is", () => {
    let read = 0;
    const own = body("b1", [slope]), { indices, ...rest } = own.mesh;
    const counted = { ...own, mesh: { ...rest, get indices() { read += 1; return indices; } } };
    const of = slantedOf(view("top"), [moved(0), moved(1)], [counted]);
    expect(of.faces).toHaveLength(2);
    expect(slantedUnder(of, { u: 100, v: 5 }, 1)).toBeNull();
    expect(read).toBe(0);
    expect(slantedUnder(of, { u: 25, v: 5 }, 1)).toBe(of.faces[1]);
    expect(read).toBeGreaterThan(0);
  });
});
