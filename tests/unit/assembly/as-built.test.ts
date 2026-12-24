import { describe, expect, it } from "vitest";
import { asBuiltJoint, asBuiltResidual } from "../../../app/src/assembly/as-built.ts";
import { relativeJointPlacement } from "../../../app/src/assembly/joint-motion.ts";
import { JOINT_TYPES } from "../../../app/src/assembly/joint-types.ts";
import { placementDeviation } from "../../../app/src/assembly/placement.ts";
import { solveTree } from "../../../app/src/assembly/tree.ts";
import { randomFrame, randomPlacement, randomSpec, seeded } from "./helpers.ts";

// 1e-8 mm / 1e-9 rad: placements up to 1e3 mm, a handful of products; the error is about 1e-12.
const MM = 1e-8;
const RAD = 1e-9;

describe("as built", () => {
  it("moves nothing, for every type, flip or not, and any two placements", () => {
    const r = seeded(31);
    for (const type of JOINT_TYPES) {
      for (let i = 0; i < 40; i++) {
        const pa = randomPlacement(r, 500);
        const pb = randomPlacement(r, 500);
        const fa = randomFrame(r, 200);
        const fb = randomFrame(r, 200);
        const { spec, values } = asBuiltJoint({ ...randomSpec(r, type), limits: undefined }, pa, fa, pb, fb);
        expect(values).toEqual(new Array(values.length).fill(0));
        expect(spec.offset).toBeUndefined();
        expect(spec.angle).toBeUndefined();
        // Placing B from A with the stored values gives the placement B already has.
        const result = solveTree(
          [{ id: "a", placement: pa, fixed: true }, { id: "b", placement: randomPlacement(r, 500) }],
          [{ id: "j1", a: "a", b: "b", frameA: fa, frameB: fb, spec, values }],
        );
        const got = result.placements.get("b")!;
        expect(placementDeviation(got, pb).distance).toBeLessThan(MM);
        expect(placementDeviation(got, pb).angle).toBeLessThan(RAD);
        // Seen from the other side (B fixed) A stays too.
        const back = solveTree(
          [{ id: "a", placement: randomPlacement(r, 500) }, { id: "b", placement: pb, fixed: true }],
          [{ id: "j1", a: "a", b: "b", frameA: fa, frameB: fb, spec, values }],
        );
        expect(placementDeviation(back.placements.get("a")!, pa).distance).toBeLessThan(MM);
        expect(placementDeviation(back.placements.get("a")!, pa).angle).toBeLessThan(RAD);
      }
    }
  });

  it("moves nothing 1000 km from the origin (relative error stays in the millimetre fraction)", () => {
    const r = seeded(32);
    const far: [number, number, number] = [1e9, -1e9, 1e9];
    for (let i = 0; i < 20; i++) {
      const pa = randomPlacement(r, 100, far);
      const pb = randomPlacement(r, 100, far);
      const fa = randomFrame(r, 50);
      const fb = randomFrame(r, 50);
      const residual = asBuiltResidual(pa, fa, false, pb, fb);
      const rel = relativeJointPlacement({ type: "rigid", asBuilt: residual }, [], fa, fb);
      const placed = solveTree([{ id: "a", placement: pa, fixed: true }, { id: "b", placement: pb }], [{ id: "j", a: "a", b: "b", frameA: fa, frameB: fb, spec: { type: "rigid", asBuilt: residual }, values: [] }]);
      // At 1e9 mm one double step is 1.2e-7 mm, so 1e-5 mm is about 100 steps of rounding over the chain.
      expect(placementDeviation(placed.placements.get("b")!, pb).distance).toBeLessThan(1e-5);
      expect(placementDeviation(placed.placements.get("b")!, pb).angle).toBeLessThan(1e-9);
      expect(rel.move.every(Number.isFinite)).toBe(true);
    }
  });

  it("lets the joint move from the as-built position afterwards", () => {
    const r = seeded(33);
    const pa = randomPlacement(r, 100);
    const pb = randomPlacement(r, 100);
    const fa = randomFrame(r, 50);
    const fb = randomFrame(r, 50);
    const { spec } = asBuiltJoint({ type: "slider" }, pa, fa, pb, fb);
    const at = (v: number) => solveTree([{ id: "a", placement: pa, fixed: true }, { id: "b", placement: pb }], [{ id: "j", a: "a", b: "b", frameA: fa, frameB: fb, spec, values: [v] }]).placements.get("b")!;
    const d = placementDeviation(at(0), at(25));
    expect(d.distance).toBeCloseTo(25, 7);
    expect(d.angle).toBeLessThan(RAD);
  });
});
