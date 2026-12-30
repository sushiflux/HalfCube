// The lights the 3D view draws: the brightest ones, whole lamps only.
import { expect, it } from "vitest";
import { litView, MAX_VIEW_LIGHTS } from "../../../app/src/viewport/view-lights.ts";
import type { AreaWorldLight, PointWorldLight } from "../../../app/src/lights/world-lights.ts";

const bulb = (lamp: string, strength: number, x = 10): PointWorldLight => ({ kind: "bulb", lamp, place: 0, position: [x, 0, 0], direction: [0, 0, 1], radius: 1, intensity: [strength, strength, strength] });
const strip = (lamp: string, place = 0): AreaWorldLight => ({ kind: "strip", lamp, place, position: [0, 0, 5], direction: [0, 0, -1], right: [1, 0, 0], width: 30, height: 1, radiance: [2, 2, 2] });

it("nothing without lamps, always the same object", () => {
  expect(litView([], [0, 0, 0])).toBe(litView([], [1, 1, 1]));
});

it("has all lamps in their order as long as there is room", () => {
  const { lights, left } = litView([bulb("z1", 1), bulb("z2", 9), strip("z3")], [0, 0, 0]);
  expect(lights.map((l) => l.shape)).toEqual(["ball", "ball", "flat", "flat", "flat"]);
  expect(left).toEqual([]);
  // The parts of a straight strip share its light and its length.
  lights.slice(2).forEach((l, i) => expect(l.position[0]).toBeCloseTo([-10, 0, 10][i]!, 9));
  expect(lights.slice(2).reduce((sum, l) => sum + l.intensity[0], 0)).toBeCloseTo(60, 9);
});

it("leaves out the weakest and says which", () => {
  const many = Array.from({ length: MAX_VIEW_LIGHTS + 3 }, (_, i) => bulb(`z${i}`, i + 1));
  const { lights, left } = litView(many, [0, 0, 0]);
  expect(lights).toHaveLength(MAX_VIEW_LIGHTS);
  expect([...left].sort()).toEqual(["z0", "z1", "z2"]);
  // A lamp far away counts less than a weaker one near by.
  expect(litView([bulb("far", 100, 1000), bulb("near", 1, 10)], [0, 0, 0], 1).left).toEqual(["far"]);
  // A lamp is drawn whole or not at all.
  expect(litView([strip("z1"), bulb("z2", 1e6)], [0, 0, 0], 3).left).toEqual(["z1"]);
});
