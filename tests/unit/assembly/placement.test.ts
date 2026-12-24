import { describe, expect, it } from "vitest";
import {
  applyDirection,
  applyPlacement,
  composePlacements,
  IDENTITY_PLACEMENT,
  invertPlacement,
  isValidPlacement,
  normalisePlacement,
  placementDeviation,
  placementsClose,
  relativePlacement,
  turnAngleBetween,
  type Placement,
} from "../../../app/src/assembly/placement.ts";
import { quatAxisAngle } from "../../../app/src/viewport/rotation.ts";
import { randomPlacement, seeded } from "./helpers.ts";

// Tolerances. Doubles carry about 1.1e-16 relative precision; a placement chain of a few steps at coordinates up to 1e3 mm loses about
// 1e-13 mm, so 1e-9 mm and 1e-9 rad leave four orders of margin and are still far finer than any CAD tolerance (1e-6 mm).
const NEAR = { distance: 1e-9, angle: 1e-9 };
const quarterAboutZ = (): Placement => ({ move: [0, 0, 0], turn: quatAxisAngle([0, 0, 1], Math.PI / 2) });

describe("placements", () => {
  it("apply turns first and moves afterwards", () => {
    const p: Placement = { move: [10, 0, 0], turn: quatAxisAngle([0, 0, 1], Math.PI / 2) };
    const out = applyPlacement(p, [1, 0, 0]);
    expect(out[0]).toBeCloseTo(10, 12);
    expect(out[1]).toBeCloseTo(1, 12);
    expect(applyDirection(p, [1, 0, 0])[1]).toBeCloseTo(1, 12);
  });

  it("compose is the same as applying one after the other", () => {
    const r = seeded(1);
    for (let i = 0; i < 50; i++) {
      const a = randomPlacement(r, 500);
      const b = randomPlacement(r, 500);
      const point: [number, number, number] = [3, -4, 5];
      const one = applyPlacement(composePlacements(a, b), point);
      const two = applyPlacement(a, applyPlacement(b, point));
      expect(Math.hypot(one[0] - two[0], one[1] - two[1], one[2] - two[2])).toBeLessThan(1e-9);
    }
  });

  it("is associative", () => {
    const r = seeded(2);
    const [a, b, c] = [randomPlacement(r, 500), randomPlacement(r, 500), randomPlacement(r, 500)] as const;
    expect(placementsClose(composePlacements(composePlacements(a, b), c), composePlacements(a, composePlacements(b, c)), NEAR)).toBe(true);
  });

  it("inverts: p * p^-1 is the identity", () => {
    const r = seeded(3);
    for (let i = 0; i < 50; i++) {
      const p = randomPlacement(r, 800);
      expect(placementsClose(composePlacements(p, invertPlacement(p)), IDENTITY_PLACEMENT, NEAR)).toBe(true);
      expect(placementsClose(composePlacements(invertPlacement(p), p), IDENTITY_PLACEMENT, NEAR)).toBe(true);
    }
  });

  it("relativePlacement equals invert(a) * b", () => {
    const r = seeded(4);
    for (let i = 0; i < 50; i++) {
      const a = randomPlacement(r, 800);
      const b = randomPlacement(r, 800);
      expect(placementsClose(relativePlacement(a, b), composePlacements(invertPlacement(a), b), NEAR)).toBe(true);
      expect(placementsClose(composePlacements(a, relativePlacement(a, b)), b, NEAR)).toBe(true);
    }
  });

  it("normalises a turn that drifted off unit length and keeps w non-negative", () => {
    const p = normalisePlacement({ move: [1, 2, 3], turn: [0, 0, -2, -2] });
    expect(Math.hypot(...p.turn)).toBeCloseTo(1, 15);
    expect(p.turn[3]).toBeGreaterThan(0);
    expect(placementsClose(p, { move: [1, 2, 3], turn: [0, 0, 2, 2] }, NEAR)).toBe(true);
    expect(normalisePlacement({ move: [0, 0, 0], turn: [0, 0, 0, 0] }).turn).toEqual([0, 0, 0, 1]);
    expect(normalisePlacement({ move: [0, 0, 0], turn: [NaN, 0, 0, 1] }).turn).toEqual([0, 0, 0, 1]);
  });

  it("compares with a tolerance, q and -q being the same turn", () => {
    const a = quarterAboutZ();
    const minus: Placement = { move: a.move, turn: [-a.turn[0], -a.turn[1], -a.turn[2], -a.turn[3]] };
    expect(placementsClose(a, minus, { distance: 0, angle: 1e-12 })).toBe(true);
    const moved: Placement = { move: [1e-4, 0, 0], turn: a.turn };
    expect(placementsClose(a, moved, { distance: 1e-3, angle: 1e-9 })).toBe(true);
    expect(placementsClose(a, moved, { distance: 1e-5, angle: 1e-9 })).toBe(false);
    expect(placementDeviation(a, moved).distance).toBeCloseTo(1e-4, 15);
  });

  it("measures tiny angles exactly (no acos near 1)", () => {
    const tiny = quatAxisAngle([1, 1, 0], 1e-10);
    expect(turnAngleBetween(tiny, [0, 0, 0, 1])).toBeCloseTo(1e-10, 20);
  });

  it("checks validity", () => {
    expect(isValidPlacement(IDENTITY_PLACEMENT)).toBe(true);
    expect(isValidPlacement({ move: [NaN, 0, 0], turn: [0, 0, 0, 1] })).toBe(false);
    expect(isValidPlacement({ move: [0, 0, 0], turn: [0, 0, 0, 2] })).toBe(false);
  });

  // Far from the origin the translations are huge but the difference between two parts is small. The relative placement subtracts first,
  // so it keeps about 1e-10 mm here (1e6 * 1.1e-16); the tolerance 1e-8 mm covers a chain of a few steps.
  it("keeps the relative position of two parts 1 km from the origin", () => {
    const r = seeded(5);
    const far: [number, number, number] = [1e6, -2e6, 3e6];
    for (let i = 0; i < 50; i++) {
      const local = randomPlacement(r, 100);
      const base = randomPlacement(r, 0, far);
      const a = composePlacements({ move: far, turn: base.turn }, IDENTITY_PLACEMENT);
      const b = composePlacements(a, local);
      const rel = relativePlacement(a, b);
      expect(placementsClose(rel, local, { distance: 1e-8, angle: 1e-9 })).toBe(true);
    }
  });
});
