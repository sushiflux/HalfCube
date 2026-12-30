// The parts while the slider of an exploded view moves: in between they stand evenly between both ends, and the picture stays around its middle.
import { describe, expect, it } from "vitest";
import type { ShownEntry } from "../../../app/src/drawing/shown.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { MOST_POINTS, explodedPath, explodeParts } from "../../../app/src/screens/main/drawing/views/explode-preview.ts";

const body = (id: string, points = 2): BodyView =>
  ({ id, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } }, edges: [{ pointStart: 0, pointCount: points }], mesh: { edgePoints: Array.from({ length: points }, (_, i) => [0, 0, (10 * i) / (points - 1)]).flat() } }) as unknown as BodyView;
const at = (id: string, z: number): ShownEntry => ({ body: id, path: [], name: id, place: { move: { x: 0, y: 0, z }, turn: { x: 0, y: 0, z: 0, w: 1 } } });
const ys = (path: string): number[] => [...path.matchAll(/[ML]\S+ (\S+?)(?=[ML]|$)/g)].map((m) => Number(m[1]));

describe("preview of an exploded view", () => {
  const parts = explodeParts([at("b1", 0), at("b2", 10)], [at("b1", 0), at("b2", 50)], [body("b1"), body("b2")]);
  it("moves the parts evenly", () => {
    const gap = (amount: number): number => {
      const [, topOfLower, lowOfUpper] = ys(explodedPath(parts, amount, { x: 0, y: 0 }, 1));
      return topOfLower! - lowOfUpper!;
    };
    expect(gap(0)).toBeCloseTo(0, 1);
    expect(gap(1)).toBeGreaterThan(30);
    expect(gap(0.5)).toBeCloseTo(gap(1) / 2, 1);
  });
  it("stays around the given middle", () => {
    for (const amount of [0, 0.3, 1]) {
      const all = ys(explodedPath(parts, amount, { x: 40, y: 70 }, 0.5));
      expect((Math.min(...all) + Math.max(...all)) / 2).toBeCloseTo(70, 1);
    }
  });
  it("draws frames instead of the edges of very large parts, and skips what is not there", () => {
    const large = explodeParts([at("b1", 0)], [at("b1", 5)], [body("b1", MOST_POINTS + 1)]);
    expect(large[0]!.runs).toHaveLength(6);
    expect(explodeParts([at("gone", 0)], [at("gone", 0)], [])).toEqual([]);
  });
});
