import { describe, expect, it } from "vitest";
import { defaultXFor, frameY, framePlacement, makeFrame } from "../../../app/src/assembly/frame.ts";
import { applyDirection, applyPlacement } from "../../../app/src/assembly/placement.ts";
import { cross, dot, length } from "../../../app/src/viewport/math.ts";
import { randomDirection, seeded } from "./helpers.ts";

const TOL = 1e-12; // unit vectors from a few multiplications: error about 1e-16, margin 4 orders

describe("frames", () => {
  it("orthonormalises: the given X loses its part along Z", () => {
    const result = makeFrame([1, 2, 3], [0, 0, 5], [1, 0, 7]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.xDerived).toBe(false);
    expect(result.frame.z).toEqual([0, 0, 1]);
    expect(result.frame.x[0]).toBeCloseTo(1, 15);
    expect(result.frame.x[2]).toBeCloseTo(0, 15);
    expect(frameY(result.frame)[1]).toBeCloseTo(1, 15);
  });

  it("is orthonormal and right-handed for random input", () => {
    const r = seeded(11);
    for (let i = 0; i < 100; i++) {
      const axis = randomDirection(r);
      const given = i % 2 === 0 ? randomDirection(r) : undefined;
      const result = makeFrame([0, 0, 0], [axis[0] * 3, axis[1] * 3, axis[2] * 3], given);
      expect(result.ok).toBe(true);
      if (!result.ok) continue;
      const { x, z } = result.frame;
      const y = frameY(result.frame);
      expect(Math.abs(length(x) - 1)).toBeLessThan(TOL);
      expect(Math.abs(length(z) - 1)).toBeLessThan(TOL);
      expect(Math.abs(dot(x, z))).toBeLessThan(TOL);
      const c = cross(x, y);
      expect(Math.hypot(c[0] - z[0], c[1] - z[1], c[2] - z[2])).toBeLessThan(TOL);
      expect(result.xDerived).toBe(given === undefined);
    }
  });

  it("chooses the same X every time when none is given, and says so", () => {
    const a = makeFrame([0, 0, 0], [0, 0, 1]);
    const b = makeFrame([5, 5, 5], [0, 0, 2]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(a.xDerived).toBe(true);
    expect(a.frame.x).toEqual([1, 0, 0]);
    expect(b.frame.x).toEqual(a.frame.x);
    expect(defaultXFor([1, 0, 0])).toEqual([0, 1, 0]);
    // The returned frame, fed back as given, is stable.
    const again = makeFrame(a.frame.origin, a.frame.z, a.frame.x);
    expect(again.ok && again.xDerived === false && again.frame.x[0] === 1).toBe(true);
  });

  it("replaces an X that is zero or parallel to Z by the chosen one", () => {
    for (const x of [[0, 0, 0], [0, 0, 4], [0, 0, -1]] as const) {
      const result = makeFrame([0, 0, 0], [0, 0, 1], x);
      expect(result.ok && result.xDerived).toBe(true);
    }
  });

  it("refuses a missing axis or a broken origin", () => {
    expect(makeFrame([0, 0, 0], [0, 0, 0])).toEqual({ ok: false, reason: "badAxis" });
    expect(makeFrame([0, 0, 0], [NaN, 0, 1])).toEqual({ ok: false, reason: "badAxis" });
    expect(makeFrame([Infinity, 0, 0], [0, 0, 1])).toEqual({ ok: false, reason: "badOrigin" });
  });

  it("turns into the placement whose axes are the frame's axes", () => {
    const r = seeded(12);
    for (let i = 0; i < 30; i++) {
      const result = makeFrame([4, 5, 6], randomDirection(r), randomDirection(r));
      if (!result.ok) throw new Error("frame");
      const p = framePlacement(result.frame);
      const z = applyDirection(p, [0, 0, 1]);
      const x = applyDirection(p, [1, 0, 0]);
      expect(Math.hypot(z[0] - result.frame.z[0], z[1] - result.frame.z[1], z[2] - result.frame.z[2])).toBeLessThan(TOL);
      expect(Math.hypot(x[0] - result.frame.x[0], x[1] - result.frame.x[1], x[2] - result.frame.x[2])).toBeLessThan(TOL);
      expect(applyPlacement(p, [0, 0, 0])).toEqual([4, 5, 6]);
    }
  });
});
