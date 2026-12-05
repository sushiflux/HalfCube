// The regions the engine finds for a sketch text whose outlines the program merged (fonts/outline.ts with fonts/union.ts): one region per
// letter with its counters as holes (and, as for a circle inside a rectangle, each counter's inside a region of its own), every outline a
// whole curve <text id>.<k> (nothing cut, since merged outlines neither cross nor overlap), each region as large as its outlines enclose,
// and as many regions as the engine's own nonzero rule makes of the font's overlapping outlines.
import { beforeAll, expect, it } from "vitest";
import type { SketchData, TextContour } from "../../../app/src/document/types.ts";
import { fontOutline, textOutline, type OutlineRequest } from "../../../app/src/fonts/outline.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

beforeAll(() => registerShippedFonts());

const plane = { kind: "originPlane", plane: "xy" } as const;

/** The area an outline encloses (its segments sampled finely; lines exactly). */
function enclosed(path: readonly number[]): number {
  const size: Record<number, number> = { 1: 2, 2: 4, 3: 6 };
  const pts: [number, number][] = [[path[1]!, path[2]!]];
  for (let i = 3; i < path.length; i += size[path[i]!]! + 1) {
    const ctrl: [number, number][] = [pts[pts.length - 1]!];
    for (let k = 1; k <= size[path[i]!]!; k += 2) ctrl.push([path[i + k]!, path[i + k + 1]!]);
    const steps = ctrl.length === 2 ? 1 : 400;
    for (let n = 1; n <= steps; n++) {
      let q = ctrl;
      while (q.length > 1) q = q.slice(1).map((b, j) => [q[j]![0] + (b[0] - q[j]![0]) * (n / steps), q[j]![1] + (b[1] - q[j]![1]) * (n / steps)] as [number, number]);
      pts.push(q[0]!);
    }
  }
  let a = 0;
  for (let i = 0; i < pts.length; i++) a += pts[i]![0] * pts[(i + 1) % pts.length]![1] - pts[(i + 1) % pts.length]![0] * pts[i]![1];
  return Math.abs(a / 2);
}

function sketchWith(request: OutlineRequest, contours: TextContour[], advance: number): SketchData {
  return {
    points: [
      { id: "p1", x: 0, y: 0 },
      { id: "p2", x: advance, y: 0 },
    ],
    lines: [],
    circles: [],
    constraints: [],
    texts: [
      {
        id: "t1",
        text: request.text,
        font: request.font,
        weight: request.weight,
        height: { value: request.height, unit: "mm" },
        anchor: "p1",
        direction: "p2",
        advance,
        contours,
        construction: false,
      },
    ],
  };
}

describeUnless(skipUnlessNativeRelease, "native engine: regions of a merged text", () => {
  it("Lt ko8B: one region per letter with its counters as holes, each outline a whole curve, as large as its outlines enclose", async () => {
    const e = await startEngine({ kind: "native", path: nativeReleaseExe });
    try {
      for (const weight of [100, 400, 900]) {
        const request: OutlineRequest = { text: "Lt ko8B", font: "Geist", weight, height: 10 };
        const merged = textOutline(request);
        const reply = (await e.client.request({ type: "sketch.solve", sketch: sketchWith(request, merged.contours, merged.advance), plane, profiles: true }).reply).message;
        const regions = reply.profiles;
        // Eleven outlines: L, t, k one each, o two, 8 and B three each. Each bounds one region on its inside.
        expect(merged.contours, `weight ${weight}`).toHaveLength(11);
        expect(regions, `weight ${weight}`).toHaveLength(11);
        // Every loop is exactly one outline (no outline is cut into pieces), and every outline is the outer loop of one region.
        for (const loop of regions.flatMap((r) => [r.outer, ...r.holes])) expect(loop).toHaveLength(1);
        expect(regions.map((r) => r.outer[0]!).sort()).toEqual(merged.contours.map((_, k) => `t1.${k}`).sort());
        // The letters are the regions whose outer loop is no counter: L, t, k without holes, o with one, 8 and B with two.
        const counters = new Set(regions.flatMap((r) => r.holes.map((h) => h[0]!)));
        expect(counters.size).toBe(5);
        const letters = regions.filter((r) => !counters.has(r.outer[0]!));
        expect(letters.map((r) => r.holes.length).sort((a, b) => a - b)).toEqual([0, 0, 0, 1, 2, 2]);

        // Each region is as large as its outer outline encloses, less its holes.
        const area = (id: string) => enclosed(merged.contours[Number(id.slice("t1.".length))]!.path);
        for (const r of regions) expect(r.area).toBeCloseTo(area(r.outer[0]!) - r.holes.reduce((s, h) => s + area(h[0]!), 0), 4);

        // The font's own overlapping outlines give the engine's nonzero rule as many regions.
        const font = fontOutline(request);
        const raw = (await e.client.request({ type: "sketch.solve", sketch: sketchWith(request, font.contours, font.advance), plane, profiles: true }).reply).message.profiles;
        expect(raw).toHaveLength(11);
      }
    } finally {
      await e.client.stop();
    }
    expect(e.schemaErrors).toEqual([]);
  });
});
