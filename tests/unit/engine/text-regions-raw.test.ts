// Raw glyph outlines as the font has them (fonts/outline.ts fontOutline, not merged): the strokes of a letter run over each other
// within one outline, which then crosses itself around small loops inside the strokes. The engine cuts such an outline at its
// crossings and keeps by the nonzero rule exactly what the merged outline (textOutline) encloses: same regions, same areas.
import { beforeAll, expect, it } from "vitest";
import type { SketchData, TextContour } from "../../../app/src/document/types.ts";
import { fontOutline, textOutline, type OutlineRequest } from "../../../app/src/fonts/outline.ts";
import { registerShippedFonts } from "../fonts/font-files.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

beforeAll(() => registerShippedFonts());

const plane = { kind: "originPlane", plane: "xy" } as const;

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

describeUnless(skipUnlessNativeRelease, "native engine: regions of a raw text outline crossing itself", () => {
  it("L and H at weights 100, 400 and 900: as many regions and the same areas as the merged outline", async () => {
    const e = await startEngine({ kind: "native", path: nativeReleaseExe });
    const rows: { what: string; merged: number; raw: number; holes: number | undefined; sameArea: boolean }[] = [];
    try {
      for (const text of ["L", "H"])
        for (const weight of [100, 400, 900]) {
          const request: OutlineRequest = { text, font: "Geist", weight, height: 10 };
          const raw = fontOutline(request);
          const merged = textOutline(request);
          const solve = async (contours: TextContour[], advance: number) =>
            (await e.client.request({ type: "sketch.solve", sketch: sketchWith(request, contours, advance), plane, profiles: true }).reply).message.profiles;
          const fromRaw = await solve(raw.contours, raw.advance);
          const fromMerged = await solve(merged.contours, merged.advance);
          rows.push({
            what: `${text} weight ${weight}`,
            merged: fromMerged.length,
            raw: fromRaw.length,
            holes: fromRaw[0]?.holes.length,
            sameArea: Math.abs((fromRaw[0]?.area ?? 0) - (fromMerged[0]?.area ?? -1)) < 1e-4,
          });
        }
      // One letter without counters: one region either way, no hole, the same area.
      expect(rows).toEqual(rows.map((r) => ({ ...r, merged: 1, raw: 1, holes: 0, sameArea: true })));
    } finally {
      await e.client.stop();
    }
    expect(e.schemaErrors).toEqual([]);
  });
});
