import { describe, expect, it } from "vitest";
import { makeFrame, type Frame } from "../../../app/src/assembly/frame.ts";
import { clampValues, restValues, swingTwist } from "../../../app/src/assembly/joint-limits.ts";
import { motionPlacement, placeFromA, placeFromB, relativeJointPlacement } from "../../../app/src/assembly/joint-motion.ts";
import { readValues, unwrapAngle, valuesFromMotion } from "../../../app/src/assembly/joint-readout.ts";
import { checkJoint, JOINT_TYPES, jointDof, VALUE_KINDS, type JointSpec, type JointType } from "../../../app/src/assembly/joint-types.ts";
import { quatFromRotationVector, rotationVectorFromQuat } from "../../../app/src/assembly/rotation-vector.ts";
import { applyDirection, applyPlacement, IDENTITY_PLACEMENT, placementDeviation, relativePlacement, type Placement } from "../../../app/src/assembly/placement.ts";
import { quatAxisAngle, quatMultiply } from "../../../app/src/viewport/rotation.ts";
import { randomFrame, randomPlacement, randomSpec, randomValues, seeded } from "./helpers.ts";

// Tolerances: lengths up to about 1e3 mm and a few chained placements give errors near 1e-13; 1e-9 mm and 1e-9 rad keep four orders of margin.
const MM = 1e-9;
const RAD = 1e-9;

const world = (): Frame => {
  const f = makeFrame([0, 0, 0], [0, 0, 1], [1, 0, 0]);
  if (!f.ok) throw new Error("frame");
  return f.frame;
};
const close = (a: readonly number[], b: readonly number[], tol = MM): void => {
  expect(a.length).toBe(b.length);
  a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(tol));
};

describe("joint types", () => {
  it("know their number and kind of values", () => {
    expect(JOINT_TYPES).toHaveLength(7);
    expect(VALUE_KINDS.rigid).toEqual([]);
    expect(VALUE_KINDS.revolute).toEqual(["angle"]);
    expect(VALUE_KINDS.slider).toEqual(["length"]);
    expect(VALUE_KINDS.cylindrical).toEqual(["length", "angle"]);
    expect(VALUE_KINDS.pinSlot).toEqual(["length", "angle"]);
    expect(VALUE_KINDS.planar).toEqual(["length", "length", "angle"]);
    expect(VALUE_KINDS.ball).toEqual(["angle", "angle", "angle"]);
    expect(JOINT_TYPES.map(jointDof)).toEqual([0, 1, 1, 2, 2, 3, 3]);
  });

  // The degrees of freedom are the rank of the motion: move each value a little and see in how many independent directions the part
  // moves. This checks the table against the maths and not only against itself.
  it("have as many free directions of motion as degrees of freedom", () => {
    const r = seeded(21);
    for (const type of JOINT_TYPES) {
      const values = randomValues(r, type);
      const base = motionPlacement(type, values);
      const h = 1e-6;
      const columns: number[][] = [];
      for (let i = 0; i < values.length; i++) {
        const moved = values.map((v, k) => (k === i ? v + h : v));
        const d = relativePlacement(base, motionPlacement(type, moved));
        const rotation = rotationVectorFromQuat(d.turn);
        columns.push([...d.move, ...rotation].map((c) => c / h));
      }
      // Gram-Schmidt: a column that adds nothing new has a residual near 0.
      const basis: number[][] = [];
      for (const c of columns) {
        let v = [...c];
        for (const b of basis) {
          const p = v.reduce((s, x, i) => s + x * b[i]!, 0);
          v = v.map((x, i) => x - p * b[i]!);
        }
        const l = Math.hypot(...v);
        if (l > 1e-4) basis.push(v.map((x) => x / l));
      }
      expect(basis.length).toBe(jointDof(type));
      expect(6 - basis.length).toBe({ rigid: 6, revolute: 5, slider: 5, cylindrical: 4, pinSlot: 4, planar: 3, ball: 3 }[type]);
    }
  });

  it("move as the table of motions says", () => {
    const p = (type: JointType, v: number[]): Placement => motionPlacement(type, v);
    expect(p("rigid", [])).toEqual(IDENTITY_PLACEMENT);
    close(applyPlacement(p("revolute", [Math.PI / 2]), [1, 0, 0]), [0, 1, 0]);
    close(p("slider", [7]).move, [0, 0, 7]);
    close(applyPlacement(p("cylindrical", [7, Math.PI / 2]), [1, 0, 0]), [0, 1, 7]);
    // Pin-slot: slide along X first, then turn about the Z axis through the moved origin.
    close(applyPlacement(p("pinSlot", [7, Math.PI / 2]), [1, 0, 0]), [7, 1, 0]);
    close(applyPlacement(p("planar", [3, 4, Math.PI / 2]), [1, 0, 0]), [3, 5, 0]);
    close(applyDirection(p("ball", [0, Math.PI / 2, 0]), [0, 0, 1]), [1, 0, 0]);
  });
});

describe("a joint places part B on part A", () => {
  it("with equal frames and no values B coincides with A", () => {
    for (const type of JOINT_TYPES) {
      const rel = relativeJointPlacement({ type }, new Array<number>(jointDof(type)).fill(0), world(), world());
      expect(placementDeviation(rel, IDENTITY_PLACEMENT).distance).toBeLessThan(MM);
      expect(placementDeviation(rel, IDENTITY_PLACEMENT).angle).toBeLessThan(RAD);
    }
  });

  it("applies offset along Z, angle about Z and flip", () => {
    expect.hasAssertions();
    const a = world();
    const b = world();
    close(relativeJointPlacement({ type: "rigid", offset: 12 }, [], a, b).move, [0, 0, 12]);
    close(applyDirection(relativeJointPlacement({ type: "rigid", angle: Math.PI / 2 }, [], a, b), [1, 0, 0]), [0, 1, 0]);
    // Flip: the Z axis of B points against the Z axis of A, and the offset runs along the flipped axis.
    const flipped = relativeJointPlacement({ type: "rigid", flip: true, offset: 5 }, [], a, b);
    close(applyDirection(flipped, [0, 0, 1]), [0, 0, -1]);
    close(flipped.move, [0, 0, -5]);
    close(applyDirection(flipped, [1, 0, 0]), [1, 0, 0]);
  });

  it("puts B so that its frame lies on the frame of A (random frames)", () => {
    expect.hasAssertions();
    const r = seeded(22);
    for (let i = 0; i < 100; i++) {
      const fa = randomFrame(r, 200);
      const fb = randomFrame(r, 200);
      const pa = randomPlacement(r, 500);
      const spec: JointSpec = { type: i % 2 === 0 ? "rigid" : "revolute", flip: r() < 0.5 };
      const pb = placeFromA(pa, relativeJointPlacement(spec, spec.type === "rigid" ? [] : [0], fa, fb));
      // The origin of frame B (in world) must be the origin of frame A (in world).
      close(applyPlacement(pb, fb.origin), applyPlacement(pa, fa.origin), 1e-8);
      // And the axis of B is the axis of A, or its opposite when flipped.
      const za = applyDirection(pa, fa.z);
      const zb = applyDirection(pb, fb.z);
      close(zb, spec.flip ? za.map((c) => -c) : za, 1e-9);
    }
  });

  it("is walked the same from either side", () => {
    const r = seeded(23);
    for (let i = 0; i < 100; i++) {
      const spec = randomSpec(r);
      const values = randomValues(r, spec.type);
      const fa = randomFrame(r, 200);
      const fb = randomFrame(r, 200);
      const pa = randomPlacement(r, 500);
      const rel = relativeJointPlacement(spec, values, fa, fb);
      const pb = placeFromA(pa, rel);
      const back = placeFromB(pb, rel);
      expect(placementDeviation(back, pa).distance).toBeLessThan(1e-8);
      expect(placementDeviation(back, pa).angle).toBeLessThan(RAD);
    }
  });
});

describe("reading the values back", () => {
  it("round-trips every type with random frames, offset, angle and flip (also multi-turn angles with a previous value)", () => {
    const r = seeded(24);
    for (const type of JOINT_TYPES) {
      for (let i = 0; i < 100; i++) {
        const spec = randomSpec(r, type);
        const values = randomValues(r, type);
        // Angles beyond one turn are only recovered relative to a nearby previous value.
        const wound = values.map((v, k) => (VALUE_KINDS[type][k] === "angle" && type !== "ball" ? v + 2 * Math.PI * Math.round((r() - 0.5) * 6) : v));
        const fa = randomFrame(r, 200);
        const fb = randomFrame(r, 200);
        const pa = randomPlacement(r, 500);
        const pb = placeFromA(pa, relativeJointPlacement(spec, wound, fa, fb));
        const previous = wound.map((v) => v + (r() - 0.5) * 0.5);
        const out = readValues(spec, fa, fb, pa, pb, previous);
        close(out.values, wound, 1e-8);
        expect(out.residual.distance).toBeLessThan(1e-8);
        expect(out.residual.angle).toBeLessThan(RAD);
        // Without a previous value the angles come back within -pi..pi, and the placement is the same.
        const plain = readValues(spec, fa, fb, pa, pb);
        const again = placeFromA(pa, relativeJointPlacement(spec, plain.values, fa, fb));
        expect(placementDeviation(again, pb).distance).toBeLessThan(1e-8);
        expect(placementDeviation(again, pb).angle).toBeLessThan(RAD);
      }
    }
  });

  it("reports a residual when the parts do not sit in the joint", () => {
    const spec: JointSpec = { type: "revolute" };
    const pb: Placement = { move: [5, 0, 0], turn: [0, 0, 0, 1] };
    const out = readValues(spec, world(), world(), IDENTITY_PLACEMENT, pb);
    expect(out.values).toEqual([0]);
    expect(out.residual.distance).toBeCloseTo(5, 12);
  });

  it("keeps an angle continuous through half a turn and many turns", () => {
    let previous: number | undefined;
    for (let step = 0; step <= 720; step++) {
      const angle = (step * Math.PI) / 180 * 5; // 0 to 3600 degrees in 5 degree steps
      const m = motionPlacement("revolute", [angle]);
      const [v] = valuesFromMotion({ type: "revolute" }, m, previous === undefined ? undefined : [previous]);
      expect(Math.abs(v! - angle)).toBeLessThan(1e-9);
      previous = v;
    }
  });

  it("uses the limits to pick the turn when there is no previous value", () => {
    expect(unwrapAngle(-Math.PI / 2, undefined, { min: 0, max: 1.75 * Math.PI })).toBeCloseTo(1.5 * Math.PI, 12);
    expect(unwrapAngle(4, undefined)).toBeCloseTo(4 - 2 * Math.PI, 12);
    expect(unwrapAngle(0.3, undefined, { min: 0 })).toBeCloseTo(0.3, 12);
    expect(unwrapAngle(7, 6.5)).toBeCloseTo(7, 12);
  });
});

describe("limits", () => {
  const spec: JointSpec = { type: "cylindrical", limits: [{ min: -10, max: 20, rest: 5 }, { min: -1, max: 1 }] };

  it("leave values inside the range alone and report no hit", () => {
    const r = clampValues(spec, [3, 0.5]);
    expect(r).toEqual({ values: [3, 0.5], hits: [], changed: false });
  });

  it("cut values beyond a limit and name the limit that was hit", () => {
    const r = clampValues(spec, [25, -4]);
    expect(r.values).toEqual([20, -1]);
    expect(r.changed).toBe(true);
    expect(r.hits).toEqual([
      { what: "value", index: 0, side: "max", excess: 5 },
      { what: "value", index: 1, side: "min", excess: 3 },
    ]);
  });

  it("report a value that stands exactly on the stop as a hit without changing it", () => {
    const r = clampValues(spec, [-10, 0]);
    expect(r.values).toEqual([-10, 0]);
    expect(r.changed).toBe(false);
    expect(r.hits).toEqual([{ what: "value", index: 0, side: "min", excess: 0 }]);
  });

  it("give the rest position cut to the range", () => {
    expect(restValues(spec)).toEqual([5, 0]);
    expect(restValues({ type: "slider", limits: [{ min: 2, max: 3 }] })).toEqual([2]);
    expect(restValues({ type: "rigid" })).toEqual([]);
    expect(restValues({ type: "ball" })).toEqual([0, 0, 0]);
  });

  it("have no limits unless given", () => {
    expect(clampValues({ type: "planar" }, [1e9, -1e9, 99])).toMatchObject({ changed: false, hits: [] });
  });
});

describe("the ball joint", () => {
  const turn = (axis: [number, number, number], angle: number) => rotationVectorFromQuat(quatAxisAngle(axis, angle));

  it("turns freely and reads any turn back", () => {
    const r = seeded(25);
    for (let i = 0; i < 200; i++) {
      const v: [number, number, number] = [(r() - 0.5) * 5, (r() - 0.5) * 5, (r() - 0.5) * 5];
      const q = quatFromRotationVector(v);
      const back = quatFromRotationVector(rotationVectorFromQuat(q));
      expect(placementDeviation({ move: [0, 0, 0], turn: back }, { move: [0, 0, 0], turn: q }).angle).toBeLessThan(RAD);
    }
  });

  it("handles no turn and the half turn (singular cases)", () => {
    expect(rotationVectorFromQuat([0, 0, 0, 1])).toEqual([0, 0, 0]);
    expect(rotationVectorFromQuat([0, 0, 0, -1])).toEqual([0, 0, 0]);
    // A half turn about -X is the same turn as about +X; the sign is fixed so the answer does not flip.
    const a = rotationVectorFromQuat(quatAxisAngle([-1, 0, 0], Math.PI));
    const b = rotationVectorFromQuat(quatAxisAngle([1, 0, 0], Math.PI));
    close(a, [Math.PI, 0, 0], 1e-12);
    close(b, [Math.PI, 0, 0], 1e-12);
  });

  it("stays continuous when a motion passes half a turn, given the previous vector", () => {
    let previous: [number, number, number] | undefined;
    for (let step = 0; step <= 100; step++) {
      const angle = 0.04 * step * Math.PI; // 0 to 4 pi about a fixed tilted axis
      const axis: [number, number, number] = [1, 2, 2];
      const q = quatAxisAngle(axis, angle);
      const v = previous ? rotationVectorFromQuat(q, previous) : rotationVectorFromQuat(q);
      const from = previous ?? v;
      expect(Math.hypot(v[0] - from[0], v[1] - from[1], v[2] - from[2])).toBeLessThan(0.2);
      previous = [v[0], v[1], v[2]];
      // The vector always stands for the same turn.
      const again = quatFromRotationVector(v);
      expect(placementDeviation({ move: [0, 0, 0], turn: again }, { move: [0, 0, 0], turn: q }).angle).toBeLessThan(1e-9);
    }
  });

  it("splits a turn into swing and twist and recomposes it", () => {
    const r = seeded(26);
    for (let i = 0; i < 100; i++) {
      const q = quatFromRotationVector([(r() - 0.5) * 5, (r() - 0.5) * 5, (r() - 0.5) * 5]);
      const { swing, twist } = swingTwist(q);
      expect(Math.abs(swing[2])).toBeLessThan(1e-12); // the swing has no part about Z
      const back = quatMultiply(swing, quatAxisAngle([0, 0, 1], twist));
      expect(placementDeviation({ move: [0, 0, 0], turn: back }, { move: [0, 0, 0], turn: q }).angle).toBeLessThan(1e-9);
    }
    // The singular case: the swing is a half turn, the twist is undefined and taken as 0.
    expect(swingTwist(quatAxisAngle([1, 0, 0], Math.PI)).twist).toBe(0);
    expect(swingTwist([0, 0, 0, 1])).toEqual({ swing: [0, 0, 0, 1], twist: 0 });
  });

  const cone = (limit: number): JointSpec => ({ type: "ball", ball: { cone: limit } });

  it("cuts the swing to the cone and reports it", () => {
    const wide = turn([1, 0, 0], 1.2);
    const r = clampValues(cone(0.5), wide);
    expect(r.changed).toBe(true);
    expect(r.hits).toEqual([{ what: "cone", excess: expect.closeTo(0.7, 9) }]);
    // After cutting, the Z axis of B is exactly the cone angle away from the Z axis of A, in the same direction.
    const z = applyDirection({ move: [0, 0, 0], turn: quatFromRotationVector([r.values[0]!, r.values[1]!, r.values[2]!]) }, [0, 0, 1]);
    expect(Math.acos(z[2])).toBeCloseTo(0.5, 9);
    expect(z[1]).toBeLessThan(0);
    expect(z[0]).toBeCloseTo(0, 9);
  });

  it("leaves a swing inside the cone alone", () => {
    const v = turn([0, 1, 0], 0.3);
    expect(clampValues(cone(0.5), v)).toMatchObject({ values: v, hits: [], changed: false });
  });

  it("cuts the twist and keeps the swing", () => {
    const spec: JointSpec = { type: "ball", ball: { twistMin: -0.2, twistMax: 0.4 } };
    const q = quatMultiply(quatAxisAngle([1, 0, 0], 0.3), quatAxisAngle([0, 0, 1], 1.0));
    const v = rotationVectorFromQuat(q);
    const r = clampValues(spec, v);
    expect(r.hits).toEqual([{ what: "twist", side: "max", excess: expect.closeTo(0.6, 9) }]);
    const { swing, twist } = swingTwist(quatFromRotationVector([r.values[0]!, r.values[1]!, r.values[2]!]));
    expect(twist).toBeCloseTo(0.4, 9);
    expect(2 * Math.atan2(Math.hypot(swing[0], swing[1]), swing[3])).toBeCloseTo(0.3, 9);
    const low = clampValues(spec, rotationVectorFromQuat(quatAxisAngle([0, 0, 1], -1)));
    expect(low.hits).toMatchObject([{ what: "twist", side: "min" }]);
  });

  it("survives a swing of exactly half a turn with a cone limit", () => {
    const r = clampValues(cone(1), [Math.PI, 0, 0]);
    expect(r.values.every(Number.isFinite)).toBe(true);
    const z = applyDirection({ move: [0, 0, 0], turn: quatFromRotationVector([r.values[0]!, r.values[1]!, r.values[2]!]) }, [0, 0, 1]);
    expect(Math.acos(z[2])).toBeCloseTo(1, 9);
  });

  it("has no cone limit from half a turn upwards", () => {
    expect(clampValues(cone(Math.PI), [Math.PI, 0, 0]).changed).toBe(false);
  });
});

describe("checking a joint", () => {
  it("accepts a good joint and names what is wrong with a bad one", () => {
    expect(checkJoint({ type: "planar" }, [1, 2, 3])).toEqual([]);
    expect(checkJoint({ type: "planar" }, [1, 2])).toEqual([{ kind: "valueCount", expected: 3, actual: 2 }]);
    expect(checkJoint({ type: "slider" }, [NaN])).toEqual([{ kind: "notFinite", what: "values" }]);
    expect(checkJoint({ type: "slider", offset: Infinity }, [0])).toEqual([{ kind: "notFinite", what: "offset" }]);
    expect(checkJoint({ type: "slider", limits: [{ min: 3, max: 1 }] }, [0])).toEqual([{ kind: "limitOrder", index: 0 }]);
    expect(checkJoint({ type: "ball", ball: { cone: -1 } }, [0, 0, 0])).toEqual([{ kind: "ballLimit" }]);
  });
});
