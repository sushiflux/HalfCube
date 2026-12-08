// A sketch on a plane of a coordinate system: the frame rule against the table shared with the engine, and the plane reference.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { coordinateSystemFrame, coordinateSystemPlaneRef, copiedSketchPlane, planeConstructionStep, planeNeeds, planeNeedsFrame, type SketchFrame } from "../../../app/src/document/sketch-plane.ts";

interface Table {
  tolerance: number;
  frames: { name: string; system: SketchFrame; planes: Record<"xy" | "xz" | "yz", SketchFrame> }[];
}
const table = JSON.parse(readFileSync(new URL("../../fixtures/engine/coordinate-system-frames.json", import.meta.url), "utf8")) as Table;

describe("the frame of a sketch on a plane of a coordinate system", () => {
  for (const c of table.frames) {
    it(`matches the table: ${c.name}`, () => {
      for (const part of ["xy", "xz", "yz"] as const) {
        const frame = coordinateSystemFrame(c.system, part);
        for (const key of ["origin", "u", "v", "normal"] as const) {
          for (const k of ["x", "y", "z"] as const) expect(Math.abs(frame[key][k] - c.planes[part][key][k]), `${part} ${key}.${k}`).toBeLessThanOrEqual(table.tolerance);
        }
      }
    });
  }
});

describe("the plane reference", () => {
  const plane = coordinateSystemPlaneRef("f3", "xz");

  it("names the step and the plane, stands on that step and takes its frame from the engine", () => {
    expect(plane).toEqual({ kind: "coordinateSystem", step: "f3", part: "xz" });
    expect(planeNeeds(plane, () => undefined)).toEqual(["f3"]);
    expect(planeNeedsFrame(plane)).toBe(true);
    expect(planeConstructionStep(plane)).toBe("f3");
  });

  it("is copied as it is for a sketch in the same place", () => {
    const copy = copiedSketchPlane(plane, () => {
      throw new Error("no face to check");
    });
    expect(copy).toEqual(plane);
    expect(copy).not.toBe(plane);
  });
});
