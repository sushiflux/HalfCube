// Many bodies in few draw calls: what shares a chunk, and that the merged buffers say the same as those of the bodies. That the picture is the same is measured in the
// real program (tests/e2e/specs/viewport-batch.spec.ts).
import { describe, expect, it } from "vitest";
import { BATCH_CELL_MM, cellOf, joined, mergeMeshes, planChunks, type BatchItem, type MeshPart } from "../../../app/src/viewport/batch.ts";
import type { Vec3 } from "../../../app/src/viewport/math.ts";

const item = (name: string, key: string, size: number): BatchItem<string> => ({ item: name, key, size });

describe("which bodies share a chunk", () => {
  it("puts only bodies with the same key together, and leaves one alone that has no partner", () => {
    const plans = planChunks([item("a", "x", 10), item("b", "y", 10), item("c", "x", 10), item("d", "z", 10)], []);
    expect(plans).toEqual([{ chunk: null, key: "x", items: ["a", "c"] }]);
  });
  it("begins a new chunk when one is full, and fills a chunk that has room first", () => {
    const plans = planChunks([item("a", "x", 60), item("b", "x", 30), item("c", "x", 30), item("d", "x", 30)], [], 100);
    expect(plans.map((p) => p.items)).toEqual([["a", "b"], ["c", "d"]]);
    expect(planChunks([item("e", "x", 10)], [{ chunk: "old", key: "x", size: 50 }], 100)).toEqual([{ chunk: "old", key: "x", items: ["e"] }]);
    expect(planChunks([item("e", "x", 10), item("f", "x", 10)], [{ chunk: "old", key: "x", size: 100 }], 100)).toEqual([{ chunk: null, key: "x", items: ["e", "f"] }]);
  });
  it("takes a body larger than a chunk too, when it finds a partner", () => {
    expect(planChunks([item("huge", "x", 500), item("small", "x", 1)], [], 100)).toEqual([]);
  });
  it("sorts bodies by where they are: near the origin into one cell, a room further on into another", () => {
    const at = (x: number) => cellOf({ min: [x - 5, 0, 0], max: [x + 5, 10, 10] });
    expect(at(0)).toBe(at(900));
    expect(at(0)).toBe(at(-900));
    expect(at(0)).not.toBe(at(BATCH_CELL_MM));
    expect(cellOf({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] })).toBe("0,0,0");
  });
});

/** One triangle per face, each with corners of its own, as the engine meshes. */
function part(at: Vec3, faces: number, rows: MeshPart["rows"]): MeshPart {
  const positions: number[] = [];
  for (let f = 0; f < faces; f++) positions.push(at[0] + f, at[1], at[2], at[0] + f + 1, at[1], at[2], at[0] + f, at[1] + 1, at[2]);
  return { positions: new Float64Array(positions), normals: new Float32Array(positions.map((_, i) => (i % 3 === 2 ? 1 : 0))), indices: new Uint32Array(faces * 3).map((_, i) => i), bounds: { min: at, max: [at[0] + faces, at[1] + 1, at[2]] }, rows };
}

describe("the merged buffers", () => {
  it("hold every triangle of every body at its place, relative to an anchor near them", () => {
    const parts = [part([9000, 10, 5000], 2, 7), part([9100, 20, 5000], 3, 9)];
    const m = mergeMeshes(parts);
    expect(Math.abs(m.anchor[0] - 9050)).toBeLessThan(60);
    const corners = (p: MeshPart) => [...p.indices].map((i) => [0, 1, 2].map((k) => p.positions[i * 3 + k]!));
    const merged = [...m.indices].map((i) => [0, 1, 2].map((k) => m.positions[i * 3 + k]! + m.anchor[k]!));
    merged.forEach((c, i) => c.forEach((v, k) => expect(v).toBeCloseTo(parts.flatMap(corners)[i]![k]!, 4)));
    expect(m.normals.length).toBe(m.positions.length);
    expect(m.bounds).toEqual({ min: [9000, 10, 5000], max: [9103, 21, 5000] });
    expect([...m.rows]).toEqual([...new Array<number>(6).fill(7), ...new Array<number>(9).fill(9)]);
  });
  it("give faces with a look of their own a row of their own", () => {
    const m = mergeMeshes([part([0, 0, 0], 1, 1), part([0, 0, 0], 3, (t) => (t === 1 ? 4 : 2))]);
    expect([...m.rows]).toEqual([1, 1, 1, 2, 2, 2, 4, 4, 4, 2, 2, 2]);
  });
  it("stay 64-bit when one list is", () => {
    expect(joined([new Float32Array([1]), new Float64Array([2])])).toEqual(new Float64Array([1, 2]));
    expect(joined([new Float32Array([1]), new Float32Array([2])])).toEqual(new Float32Array([1, 2]));
  });
});
