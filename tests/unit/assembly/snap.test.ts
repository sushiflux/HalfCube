// Rounding noise in worked-out placements (placement.ts, snapPlacement) and the as-built residual without it (as-built.ts): what is below the thresholds is exactly 0,
// a residual that is the identity is not stored, and everything above the thresholds is left as it is.
import { describe, expect, it } from "vitest";
import { asBuiltJoint, asBuiltResidual } from "../../../app/src/assembly/as-built.ts";
import { framePlacement } from "../../../app/src/assembly/frame.ts";
import { FLIP_PLACEMENT } from "../../../app/src/assembly/joint-motion.ts";
import { JOINT_TYPES } from "../../../app/src/assembly/joint-types.ts";
import {
  composePlacements,
  invertPlacement,
  isIdentityPlacement,
  normalisePlacement,
  placementsClose,
  relativePlacement,
  SNAP_DEGREES,
  SNAP_MM,
  SNAP_TOLERANCE,
  snapDegrees,
  snapLength,
  snapPlacement,
  type Placement,
} from "../../../app/src/assembly/placement.ts";
import { quatAxisAngle } from "../../../app/src/viewport/rotation.ts";
import { randomFrame, randomPlacement, seeded } from "./helpers.ts";

/** The numbers as text, so that 0 and -0 differ and a failure shows both. */
const spell = (numbers: readonly number[]): string[] => numbers.map((v) => (Object.is(v, -0) ? "-0" : String(v)));

describe("the thresholds", () => {
  it("are 1e-9 mm and 1e-9 degrees: below is exactly 0 (never -0), at and above stays", () => {
    expect(SNAP_MM).toBe(1e-9);
    expect(SNAP_DEGREES).toBe(1e-9);
    for (const noise of [1e-13, 1e-10, 9.9e-10, 1e-300]) {
      expect(Object.is(snapLength(noise), 0)).toBe(true);
      expect(Object.is(snapLength(-noise), 0)).toBe(true);
      expect(Object.is(snapDegrees(noise), 0)).toBe(true);
      expect(Object.is(snapDegrees(-noise), 0)).toBe(true);
    }
    expect(Object.is(snapLength(-0), 0)).toBe(true);
    for (const value of [1e-9, 1.1e-9, 1e-6, -0.001, 5, 1234.5678]) {
      expect(snapLength(value)).toBe(value);
      expect(snapDegrees(value)).toBe(value);
    }
  });
});

describe("snapPlacement", () => {
  it("leaves a clean placement alone, the same object", () => {
    for (const p of [
      { move: [0, 0, 0], turn: [0, 0, 0, 1] },
      { move: [5, -3.25, 1e-6], turn: quatAxisAngle([0, 0, 1], 0.3) },
      { move: [0, 0, 100], turn: [0, 0, 1, 0] },
    ] as Placement[]) {
      expect(snapPlacement(p)).toBe(p);
    }
  });

  it("makes noise in the move exactly 0 and keeps the rest", () => {
    const snapped = snapPlacement({ move: [1e-13, -4e-12, 7.000000000000001], turn: [0, 0, 0, 1] });
    expect(spell(snapped.move)).toEqual(spell([0, 0, 7.000000000000001]));
    expect(spell(snapped.turn)).toEqual(spell([0, 0, 0, 1]));
  });

  it("makes noise in the turn exactly 0, so a turn that is none is the identity turn", () => {
    const snapped = snapPlacement({ move: [0, 0, 0], turn: [3e-17, -2e-13, 1e-14, 1] });
    expect(spell(snapped.turn)).toEqual(spell([0, 0, 0, 1]));
    expect(isIdentityPlacement(snapped)).toBe(true);
  });

  it("keeps a real turn a unit quaternion and removes the noise beside it", () => {
    const real = quatAxisAngle([0, 0, 1], 0.5);
    const snapped = snapPlacement({ move: [0, 0, 0], turn: [1e-15, -1e-15, real[2], real[3]] });
    expect(spell([snapped.turn[0], snapped.turn[1]])).toEqual(spell([0, 0]));
    expect(Math.hypot(...snapped.turn)).toBeCloseTo(1, 15);
    expect(snapped.turn[2]).toBeCloseTo(real[2], 15);
    expect(snapped.turn[3]).toBeCloseTo(real[3], 15);
  });

  it("holds for the half turn too (w is the noise there), and a negative w leaves no -0 behind", () => {
    expect(spell(snapPlacement({ move: [0, 0, 0], turn: [0, 0, 1, 1e-13] }).turn)).toEqual(spell([0, 0, 1, 0]));
    // q and -q are one turn: w stays >= 0.
    const flipped = snapPlacement({ move: [0, 0, 0], turn: [1e-14, 0, 0, -1] });
    expect(spell(flipped.turn)).toEqual(spell([0, 0, 0, 1]));
  });

  it("keeps a turn of a hundredth of a degree: nothing real is taken away", () => {
    const tiny = quatAxisAngle([1, 0, 0], (0.01 * Math.PI) / 180);
    expect(snapPlacement({ move: [0, 0, 0], turn: tiny }).turn[0]).toBe(tiny[0]);
    // Just above the thresholds (2e-9 degrees about X, 2e-9 mm) it stays; just below it goes.
    const above = quatAxisAngle([1, 0, 0], (2e-9 * Math.PI) / 180);
    expect(snapPlacement({ move: [2e-9, 0, 0], turn: above })).toMatchObject({ move: [2e-9, 0, 0] });
    expect(snapPlacement({ move: [0, 0, 0], turn: above }).turn[0]).not.toBe(0);
    const below = quatAxisAngle([1, 0, 0], (0.9e-9 * Math.PI) / 180);
    expect(isIdentityPlacement(snapPlacement({ move: [0, 0, 0], turn: below }))).toBe(true);
  });

  it("the tolerance for 'the same place' is the same noise: a part 1e-13 off is where it was, one 1e-6 mm off is not", () => {
    const here: Placement = { move: [10, 20, 30], turn: quatAxisAngle([0, 1, 0], 0.4) };
    expect(placementsClose(here, { move: [10 + 1e-13, 20, 30 - 5e-13], turn: normalisePlacement({ move: [0, 0, 0], turn: [1e-14, here.turn[1], 1e-15, here.turn[3]] }).turn }, SNAP_TOLERANCE)).toBe(true);
    expect(placementsClose(here, { move: [10 + 1e-6, 20, 30], turn: here.turn }, SNAP_TOLERANCE)).toBe(false);
  });
});

describe("the as-built residual without noise", () => {
  /** Part B put where a joint with this residual puts it, as the solver does it: a, frame a, flip, residual, the inverse of frame b. */
  const placedBy = (pa: Placement, residual: Placement, flip: boolean, frameA: ReturnType<typeof randomFrame>, frameB: ReturnType<typeof randomFrame>): Placement => {
    const a = composePlacements(pa, framePlacement(frameA));
    return composePlacements(composePlacements(flip ? composePlacements(a, FLIP_PLACEMENT) : a, residual), invertPlacement(framePlacement(frameB)));
  };
  const raw = (pa: Placement, fa: ReturnType<typeof randomFrame>, flip: boolean, pb: Placement, fb: ReturnType<typeof randomFrame>): Placement => {
    const a = composePlacements(pa, framePlacement(fa));
    return normalisePlacement(relativePlacement(flip ? composePlacements(a, FLIP_PLACEMENT) : a, composePlacements(pb, framePlacement(fb))));
  };

  it("parts that sit right (frames on each other): the residual is exactly the identity, where the plain computation leaves noise", () => {
    const r = seeded(77);
    let noisy = 0;
    for (let i = 0; i < 60; i++) {
      const pa = randomPlacement(r, 500);
      const fa = randomFrame(r, 200);
      const fb = randomFrame(r, 200);
      const flip = i % 2 === 0;
      const pb = placedBy(pa, { move: [0, 0, 0], turn: [0, 0, 0, 1] }, flip, fa, fb);
      const plain = raw(pa, fa, flip, pb, fb);
      if (!isIdentityPlacement(plain)) noisy += 1;
      // The noise is far below the thresholds ...
      expect(placementsClose(plain, { move: [0, 0, 0], turn: [0, 0, 0, 1] }, SNAP_TOLERANCE)).toBe(true);
      // ... and gone.
      const residual = asBuiltResidual(pa, fa, flip, pb, fb);
      expect(spell(residual.move)).toEqual(spell([0, 0, 0]));
      expect(spell(residual.turn)).toEqual(spell([0, 0, 0, 1]));
      expect(isIdentityPlacement(residual)).toBe(true);
    }
    // Guard: the set-up really makes noise (otherwise the test proves nothing).
    expect(noisy).toBeGreaterThan(30);
  });

  it("a residual that is a move along Z and a turn about Z has exactly 0 in the other components", () => {
    const r = seeded(78);
    const wanted: Placement = { move: [0, 0, 12.5], turn: quatAxisAngle([0, 0, 1], 0.7) };
    let noisy = 0;
    for (let i = 0; i < 60; i++) {
      const pa = randomPlacement(r, 500);
      const fa = randomFrame(r, 200);
      const fb = randomFrame(r, 200);
      const flip = i % 3 === 0;
      const pb = placedBy(pa, wanted, flip, fa, fb);
      const plain = raw(pa, fa, flip, pb, fb);
      if (plain.move[0] !== 0 || plain.move[1] !== 0 || plain.turn[0] !== 0 || plain.turn[1] !== 0) noisy += 1;
      const residual = asBuiltResidual(pa, fa, flip, pb, fb);
      expect(spell([residual.move[0], residual.move[1], residual.turn[0], residual.turn[1]])).toEqual(spell([0, 0, 0, 0]));
      expect(residual.move[2]).toBeCloseTo(12.5, 9);
      expect(residual.turn[2]).toBeCloseTo(wanted.turn[2], 12);
      expect(residual.turn[3]).toBeCloseTo(wanted.turn[3], 12);
    }
    expect(noisy).toBeGreaterThan(30);
  });

  it("asBuiltJoint keeps the residual as exactly the identity when the frames lie on each other (the joint stays as built), for every type; no offset, no angle, values 0", () => {
    const r = seeded(79);
    for (const type of JOINT_TYPES) {
      const pa = randomPlacement(r, 300);
      const fa = randomFrame(r, 100);
      const fb = randomFrame(r, 100);
      const flip = type.length % 2 === 0;
      const pb = placedBy(pa, { move: [0, 0, 0], turn: [0, 0, 0, 1] }, flip, fa, fb);
      const { spec, values } = asBuiltJoint({ type, flip, offset: 3, angle: 0.2 }, pa, fa, pb, fb);
      expect(spec).toEqual({ type, flip, asBuilt: { move: [0, 0, 0], turn: [0, 0, 0, 1] } });
      expect(spec.asBuilt && [...spec.asBuilt.move, ...spec.asBuilt.turn].map((v) => Object.is(v, -0))).toEqual(new Array(7).fill(false));
      expect(spec).not.toHaveProperty("offset");
      expect(spec).not.toHaveProperty("angle");
      expect(values.every((v) => v === 0)).toBe(true);
    }
  });

  it("asBuiltJoint keeps a residual that is really there", () => {
    const r = seeded(80);
    const pa = randomPlacement(r, 300);
    const fa = randomFrame(r, 100);
    const fb = randomFrame(r, 100);
    const pb = placedBy(pa, { move: [0, 0, 1e-6], turn: [0, 0, 0, 1] }, false, fa, fb);
    const { spec } = asBuiltJoint({ type: "slider" }, pa, fa, pb, fb);
    expect(spec.asBuilt).toBeDefined();
    expect(spec.asBuilt!.move[2]).toBeCloseTo(1e-6, 9);
    expect(spell([spec.asBuilt!.move[0], spec.asBuilt!.move[1]])).toEqual(spell([0, 0]));
  });
});
