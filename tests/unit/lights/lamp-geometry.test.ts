// Where a lamp sits when the model changes under it, and what it has lost when its face, edge or body is gone.
import { describe, expect, it } from "vitest";
import type { Lamp, LampSeat } from "../../../app/src/document/types.ts";
import { edgeNameOf, intoBody, lampOnBody, seatAt, seatPoint, stripPieces, targetAt, targetPoint } from "../../../app/src/lights/lamp-geometry.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { at, lampBox, movedBox, QUARTER } from "./helpers.ts";

const box = lampBox("b1", [0, 0, 0], [40, 20, 10]);
const seat = (view: BodyView, point: [number, number, number], face = "f1:side0"): LampSeat => ({ path: [], ...seatAt(view, face, point)! });

describe("the seat of a lamp", () => {
  it("is the point of the face nearest to the click, with the direction out of the body", () => {
    expect(seatPoint(box, seat(box, [10, 5, 12]))).toEqual({ point: [10, 5, 10], normal: [0, 0, 1] });
    // Beside the face: on its border.
    expect(seatPoint(box, seat(box, [100, 5, 10]))!.point).toEqual([40, 5, 10]);
    expect(Object.is(seat(box, [10, 5, 0], "f1:side1").normal.x, 0)).toBe(true);
    expect(seatAt(box, "f1:gone", [0, 0, 0])).toBeNull();
  });

  it("moves and turns with the body when that is moved as a whole", () => {
    const stored = seat(box, [10, 5, 10]);
    const moved = movedBox(box, ([x, y, z]) => [100 - y, x, z + 7], ([x, y, z]) => [-y, x, z]);
    const now = seatPoint(moved, stored)!;
    [95, 10, 17].forEach((v, i) => expect(now.point[i]).toBeCloseTo(v, 6));
    expect(now.normal).toEqual([0, 0, 1]);
  });

  it("stays where it was when the body gets another shape, and comes back onto the face", () => {
    const stored = seat(box, [30, 5, 10]);
    // Higher: it goes up with the face. Shorter: to its border.
    expect(seatPoint(lampBox("b1", [0, 0, 0], [40, 20, 25]), stored)!.point).toEqual([30, 5, 25]);
    expect(seatPoint(lampBox("b1", [0, 0, 0], [22, 20, 10]), stored)!.point).toEqual([22, 5, 10]);
  });

  it("on a body without corners follows the middle of the face", () => {
    const round = (view: BodyView): BodyView => ({ ...view, vertices: [] });
    const stored = seat(round(box), [30, 10, 10]);
    expect(stored.marks).toBeUndefined();
    const now = seatPoint(round(lampBox("b1", [100, 0, 0], [40, 20, 10])), stored)!;
    [130, 10, 10].forEach((v, i) => expect(now.point[i]).toBeCloseTo(v, 6));
  });

  it("finds the face by its short name and by the only piece that is left of it", () => {
    const short = { ...box, faces: box.faces.map((f, i) => (i === 0 ? { ...f, name: "f1:side0:very:long", refName: "f1:side0" } : f)) };
    expect(seatPoint(short, seat(box, [1, 1, 10]))).not.toBeNull();
    const cut = (names: string[]): BodyView => ({ ...box, faces: [...names.map((name) => ({ ...box.faces[0]!, name })), ...box.faces.slice(1)] });
    expect(seatPoint(cut(["f1:side0#1"]), seat(box, [1, 1, 10]))).not.toBeNull();
    // Two pieces: nobody says which.
    expect(seatPoint(cut(["f1:side0#1", "f1:side0#2"]), seat(box, [1, 1, 10]))).toBeNull();
  });
});

it("a target on a body moves with it; a free one stays", () => {
  const target = { path: [], ...targetAt(box, [40, 20, 10]) };
  const moved = movedBox(box, ([x, y, z]) => [x + 5, y, z]);
  expect(targetPoint(moved, target)).toEqual([45, 20, 10]);
  expect(targetPoint(undefined, { path: [], at: { x: 1, y: 2, z: 3 } })).toEqual([1, 2, 3]);
});

describe("a strip", () => {
  it("runs along the edge and shines out between its two faces", () => {
    const [piece, ...more] = stripPieces(box, { edge: "f1:edge" })!;
    expect(more).toEqual([]);
    expect(piece).toMatchObject({ middle: [20, 0, 10], along: [1, 0, 0], length: 40 });
    [0, -Math.SQRT1_2, Math.SQRT1_2].forEach((v, i) => expect(piece!.out[i]).toBeCloseTo(v, 6));
    expect(stripPieces(box, { edge: "f1:other" })).toBeNull();
    expect(edgeNameOf(box, "f1:edge")).toBe("f1:edge");
  });

  it("follows a curve in at most 16 straight pieces", () => {
    const points = Array.from({ length: 101 }, (_, i) => [10 * Math.cos((i / 100) * Math.PI), 10 * Math.sin((i / 100) * Math.PI), 10]).flat();
    const arc = { ...box, edges: [{ name: "f1:arc", pointStart: 0, pointCount: 101, curve: "circle" }], mesh: { ...box.mesh, edgePoints: Float64Array.from(points) } } as unknown as BodyView;
    const pieces = stripPieces(arc, { edge: "f1:arc" })!;
    expect(pieces).toHaveLength(16);
    expect(pieces.reduce((sum, p) => sum + p.length, 0)).toBeCloseTo(10 * Math.PI, 0);
    for (const p of pieces) expect(Math.abs(p.out[0] * p.along[0] + p.out[1] * p.along[1] + p.out[2] * p.along[2])).toBeLessThan(1e-9);
  });
});

it("says what a lamp has lost", () => {
  const bulb = { id: "z1", name: "L", kind: "bulb", in: "root", color: "#ffffff", strength: 5, size: 1, seat: seat(box, [1, 1, 10]) } as Lamp;
  const strip = { id: "z2", name: "L", kind: "strip", in: "root", color: "#ffffff", strength: 5, edge: { path: [], body: "b1", edge: "f1:gone" } } as Lamp;
  expect(lampOnBody(box, bulb).state).toBe("ok");
  expect(lampOnBody(undefined, bulb)).toEqual({ state: "missing", fault: "body" });
  expect(lampOnBody(lampBox("b1", [0, 0, 0], [1, 1, 1], "f9"), bulb)).toEqual({ state: "missing", fault: "face" });
  expect(lampOnBody(box, strip)).toEqual({ state: "missing", fault: "edge" });
});

it("a point of the view goes into the coordinates of the body", () => {
  const p = intoBody(at([10, 0, 0], QUARTER), [10, 5, 1]);
  [5, 0, 1].forEach((v, i) => expect(p[i]).toBeCloseTo(v, 9));
});
