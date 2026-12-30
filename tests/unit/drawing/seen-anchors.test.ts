// Whether a view that is cut open still shows what a dimension points at, for as many dimensions and as large a part as a document may have.
import { expect, it } from "vitest";
import type { FlatArea, ViewLine } from "../../../app/src/drawing/curves.ts";
import { isSeen, onHatching } from "../../../app/src/drawing/seen-anchors.ts";
import { basisOf } from "../../../app/src/drawing/viewspace.ts";

const circle = (x: number, radius: number) => ({ kind: "circle", center: { x, y: 0 }, radius }) as const;

it("a thousand corners beside very large round lines do not hold up the window", () => {
  const lines = [0, 1, 2, 3].map((i) => ({ entry: 0, name: `f${i}`, visible: true, class: "cut", curve: circle(0, 1e6) }) as unknown as ViewLine);
  const frame = { view: { id: "z1", kind: "section" }, basis: basisOf("top"), whole: { trust: "exact", doubts: [], leftOut: [], box: undefined, lines, areas: [], covers: [] }, opened: "all" } as unknown as Parameters<typeof isSeen>[0];
  const names = { own: new Set<string>(), beside: new Set(["f0", "f1", "f2", "f3"]) };
  const seen = (x: number) => isSeen(frame, 0, { kind: "vertex", at: { body: "b1" }, vertex: "v" }, { kind: "point", at: { x, y: 0, z: 0 } }, names);
  const from = performance.now();
  expect(Array.from({ length: 1000 }, (_, i) => seen(5 + i)).filter(Boolean)).toEqual([]);
  expect(seen(1e6)).toBe(true);
  expect(performance.now() - from).toBeLessThan(3000);
}, 60_000);

it("tells the hatching from its holes, also beside many of them, without holding up the window", () => {
  const areas = [{ entry: 0, border: [circle(150_000, 220_000), ...Array.from({ length: 300 }, (_, i) => circle(i * 1000, 400))] }] as unknown as FlatArea[];
  const from = performance.now();
  for (let i = 0; i < 300; i++) {
    const at = onHatching(areas);
    expect([at({ u: i * 1000, v: 0.5 }), at({ u: i * 1000 + 500, v: 0.5 }), at({ u: -80_000, v: 0.5 })]).toEqual([false, true, false]);
  }
  expect(performance.now() - from).toBeLessThan(2000);
}, 60_000);
