import { describe, expect, it } from "vitest";
import { compareIds } from "../../../app/src/assembly/ids.ts";
import { readValues } from "../../../app/src/assembly/joint-readout.ts";
import { JOINT_TYPES, jointDof, VALUE_KINDS, type JointSpec } from "../../../app/src/assembly/joint-types.ts";
import { applyPlacement, IDENTITY_PLACEMENT, placementDeviation, type Placement } from "../../../app/src/assembly/placement.ts";
import { solveTree, type TreeJoint, type TreePart } from "../../../app/src/assembly/tree.ts";
import { makeFrame, type Frame } from "../../../app/src/assembly/frame.ts";
import { randomFrame, randomPlacement, randomSpec, randomValues, seeded, type Random } from "./helpers.ts";

// Tolerances. Parts lie within about 1e3 mm of the origin and a chain is up to 60 joints long. Each step loses about 1e-13 mm and 1e-16 rad,
// so a chain stays below 1e-11; 1e-8 mm and 1e-9 rad leave three orders of margin and are still tighter than any CAD tolerance.
const MM = 1e-8;
const RAD = 1e-9;

const frame = (origin: [number, number, number], axis: [number, number, number], x?: [number, number, number]): Frame => {
  const f = makeFrame(origin, axis, x);
  if (!f.ok) throw new Error("frame");
  return f.frame;
};
const WORLD = frame([0, 0, 0], [0, 0, 1], [1, 0, 0]);
const part = (id: string, placement: Placement = IDENTITY_PLACEMENT, fixed = false): TreePart => ({ id, placement, fixed });
const joint = (id: string, a: string, b: string, spec: JointSpec, values: number[] = [], over: Partial<TreeJoint> = {}): TreeJoint => ({ id, a, b, frameA: WORLD, frameB: WORLD, spec, values, ...over });
const shuffle = <T,>(items: readonly T[], r: Random): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(r() * (i + 1));
    [out[i], out[k]] = [out[k]!, out[i]!];
  }
  return out;
};

interface RandomAssembly {
  parts: TreePart[];
  joints: TreeJoint[];
}

/** A random tree: part k hangs on a random earlier part by a random joint type, with random frames, values and a random side A/B. */
function randomTree(r: Random, count: number, extent = 300, centre: [number, number, number] = [0, 0, 0]): RandomAssembly {
  const parts: TreePart[] = [{ id: "i0", placement: randomPlacement(r, extent, centre), fixed: true }];
  const joints: TreeJoint[] = [];
  for (let k = 1; k < count; k++) {
    parts.push({ id: `i${k}`, placement: randomPlacement(r, extent, centre) });
    const parent = `i${Math.floor(r() * k)}`;
    const spec = randomSpec(r);
    const swap = r() < 0.5;
    joints.push({ id: `j${k}`, a: swap ? `i${k}` : parent, b: swap ? parent : `i${k}`, frameA: randomFrame(r, 100), frameB: randomFrame(r, 100), spec, values: randomValues(r, spec.type) });
  }
  return { parts, joints };
}

/** Every used joint must hold in the result: reading its values back from the two placements gives the values and no residual. */
function expectJointsHold(result: ReturnType<typeof solveTree>, joints: readonly TreeJoint[], tolerance = MM): void {
  for (const u of result.used) {
    const j = joints.find((x) => x.id === u.joint)!;
    const out = readValues(j.spec, j.frameA!, j.frameB!, result.placements.get(j.a)!, result.placements.get(j.b)!, u.values);
    expect(out.residual.distance).toBeLessThan(tolerance);
    expect(out.residual.angle).toBeLessThan(RAD);
    out.values.forEach((v, i) => expect(Math.abs(v - u.values[i]!)).toBeLessThan(tolerance));
  }
}

describe("compareIds", () => {
  it("sorts digit runs by value", () => {
    expect(["i10", "i2", "i1", "b3", "i2a"].sort(compareIds)).toEqual(["b3", "i1", "i2", "i2a", "i10"]);
    expect(compareIds("j1", "j1")).toBe(0);
  });
});

describe("the tree walk", () => {
  it("places a hinge: a door turns about the hinge axis", () => {
    const hinge = frame([0, 0, 0], [0, 0, 1], [1, 0, 0]);
    const r = solveTree([part("frame", IDENTITY_PLACEMENT, true), part("door")], [joint("j1", "frame", "door", { type: "revolute" }, [Math.PI / 2], { frameA: hinge, frameB: hinge })]);
    const p = applyPlacement(r.placements.get("door")!, [100, 0, 0]);
    expect(p[0]).toBeCloseTo(0, 9);
    expect(p[1]).toBeCloseTo(100, 9);
    expect(r.anchors).toEqual({ fixed: ["frame"], assumed: [], noFixedPart: false });
    expect(r.used).toMatchObject([{ joint: "j1", from: "frame", to: "door", clamped: false }]);
  });

  it("works whichever side of the joint is placed first", () => {
    const spec: JointSpec = { type: "slider" };
    const fa = frame([10, 0, 0], [0, 0, 1], [1, 0, 0]);
    const fb = frame([0, 5, 0], [0, 0, 1], [1, 0, 0]);
    const j = joint("j1", "a", "b", spec, [20], { frameA: fa, frameB: fb });
    const fromA = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b")], [j]);
    // Now B is the fixed part, at the placement the first walk gave it: A must come out where it was.
    const fromB = solveTree([part("a", randomPlacement(seeded(1), 50)), part("b", fromA.placements.get("b"), true)], [j]);
    expect(placementDeviation(fromB.placements.get("a")!, IDENTITY_PLACEMENT).distance).toBeLessThan(MM);
    expect(placementDeviation(fromB.placements.get("a")!, IDENTITY_PLACEMENT).angle).toBeLessThan(RAD);
    expect(fromB.used[0]).toMatchObject({ from: "b", to: "a" });
  });

  it("calculates rigid joints like every other joint and never merges parts", () => {
    const parts = [part("i1", IDENTITY_PLACEMENT, true), part("i2"), part("i3"), part("i4")];
    const joints = [
      joint("j1", "i1", "i2", { type: "rigid", offset: 10 }),
      joint("j2", "i2", "i3", { type: "rigid", offset: 10 }),
      joint("j3", "i3", "i4", { type: "revolute" }, [0.5]),
    ];
    const r = solveTree(parts, joints);
    // Every joint appears as its own step in the walk, rigid ones included, and each part has its own placement.
    expect(r.used.map((u) => u.joint)).toEqual(["j1", "j2", "j3"]);
    expect(r.placements.get("i3")!.move[2]).toBeCloseTo(20, 12);
    expect(r.dof.perPart.get("i3")).toBe(0);
    expect(r.dof.perPart.get("i4")).toBe(1);
  });

  it("takes the first part as fixed when none is, and says so", () => {
    const start = randomPlacement(seeded(2), 50);
    const r = solveTree([part("i7", start), part("i8")], [joint("j1", "i7", "i8", { type: "slider" }, [5])]);
    expect(r.anchors).toEqual({ fixed: [], assumed: ["i7"], noFixedPart: true });
    expect(r.placements.get("i7")).toBe(start);
    expect(r.placements.get("i8")!.move).not.toEqual(IDENTITY_PLACEMENT.move);
  });

  it("anchors a separate group that no fixed part reaches at its first part", () => {
    const r = solveTree(
      [part("a", IDENTITY_PLACEMENT, true), part("b"), part("c"), part("d")],
      [joint("j1", "a", "b", { type: "slider" }, [1]), joint("j2", "c", "d", { type: "slider" }, [1])],
    );
    expect(r.anchors).toEqual({ fixed: ["a"], assumed: ["c"], noFixedPart: false });
    expect(r.placements.get("d")!.move[2]).toBeCloseTo(1, 12);
  });

  it("keeps parts without a joint where they are", () => {
    const loose = randomPlacement(seeded(3), 50);
    const r = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b", loose), part("c")], [joint("j1", "a", "c", { type: "slider" }, [4])]);
    expect(r.placements.get("b")).toBe(loose);
    expect(r.dof.loose).toEqual(["b"]);
    expect(r.dof.perPart.get("b")).toBe(6);
    expect(r.dof.assembly).toBe(1 + 6);
  });

  it("keeps a fixed part exactly where it is, bit for bit", () => {
    const p = randomPlacement(seeded(4), 300);
    const r = solveTree([part("a", p, true), part("b")], [joint("j1", "a", "b", { type: "revolute" }, [1])]);
    expect(r.placements.get("a")).toBe(p);
  });

  it("counts the degrees of freedom of a chain", () => {
    const r = solveTree(
      [part("a", IDENTITY_PLACEMENT, true), part("b"), part("c"), part("d")],
      [joint("j1", "a", "b", { type: "revolute" }, [0]), joint("j2", "b", "c", { type: "planar" }, [0, 0, 0]), joint("j3", "a", "d", { type: "ball" }, [0, 0, 0])],
    );
    expect(Object.fromEntries(r.dof.perPart)).toEqual({ a: 0, b: 1, c: 4, d: 3 });
    expect(r.dof.assembly).toBe(1 + 3 + 3);
  });

  it("reports the degrees of freedom of every type in a one-joint tree", () => {
    for (const type of JOINT_TYPES) {
      const r = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b")], [joint("j", "a", "b", { type }, new Array<number>(jointDof(type)).fill(0))]);
      expect(r.dof.perPart.get("b")).toBe(VALUE_KINDS[type].length);
      expect(r.dof.assembly).toBe(VALUE_KINDS[type].length);
    }
  });

  it("cuts values to the limits and reports it", () => {
    const r = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b")], [joint("j", "a", "b", { type: "slider", limits: [{ min: 0, max: 10 }] }, [25])]);
    expect(r.placements.get("b")!.move[2]).toBeCloseTo(10, 12);
    expect(r.used[0]).toMatchObject({ clamped: true, values: [10], hits: [{ what: "value", index: 0, side: "max", excess: 15 }] });
  });
});

describe("loops, suppressed joints, lost references", () => {
  const triangle = (): { parts: TreePart[]; joints: TreeJoint[] } => ({
    parts: [part("a", IDENTITY_PLACEMENT, true), part("b"), part("c")],
    joints: [
      joint("j1", "a", "b", { type: "slider" }, [10]),
      joint("j2", "b", "c", { type: "slider" }, [10]),
      joint("j3", "c", "a", { type: "slider" }, [3]),
    ],
  });

  it("reports the joint that closes a loop and does not apply it", () => {
    const { parts, joints } = triangle();
    const r = solveTree(parts, joints);
    // The walk is breadth first from the fixed part, joints in id order: a places b (j1) and c (j3), so b - c (j2) closes the loop.
    expect(r.loops).toEqual([{ joint: "j2", a: "b", b: "c" }]);
    expect(r.used.map((u) => u.joint)).toEqual(["j1", "j3"]);
    // c lies where j3 put it (3 against its direction, walked from the B side), not where j2 would have put it: nothing half calculated.
    expect(r.placements.get("b")!.move[2]).toBeCloseTo(10, 12);
    expect(r.placements.get("c")!.move[2]).toBeCloseTo(-3, 12);
    expect(r.placements.get("a")).toBe(parts[0]!.placement);
  });

  it("reports the same loop joint however the lists are ordered", () => {
    const r0 = seeded(41);
    const { parts, joints } = triangle();
    const base = solveTree(parts, joints);
    for (let i = 0; i < 20; i++) {
      const r = solveTree(shuffle(parts, r0), shuffle(joints, r0));
      expect(r.loops).toEqual(base.loops);
      expect([...r.placements].sort(([x], [y]) => compareIds(x, y))).toEqual([...base.placements].sort(([x], [y]) => compareIds(x, y)));
    }
  });

  it("treats a second joint between the same two parts, and a joint between two fixed parts, as a loop", () => {
    const twice = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b")], [joint("j1", "a", "b", { type: "slider" }, [1]), joint("j2", "b", "a", { type: "slider" }, [2])]);
    expect(twice.loops.map((l) => l.joint)).toEqual(["j2"]);
    const grounded = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b", IDENTITY_PLACEMENT, true)], [joint("j1", "a", "b", { type: "slider" }, [1])]);
    expect(grounded.loops.map((l) => l.joint)).toEqual(["j1"]);
    expect(grounded.used).toEqual([]);
  });

  it("does not count a loop joint in the degrees of freedom", () => {
    const { parts, joints } = triangle();
    expect(solveTree(parts, joints).dof.assembly).toBe(2);
  });

  it("skips suppressed joints and leaves their parts where they are", () => {
    const where = randomPlacement(seeded(5), 50);
    const r = solveTree([part("a", IDENTITY_PLACEMENT, true), part("b", where)], [joint("j1", "a", "b", { type: "slider" }, [10], { suppressed: true })]);
    expect(r.skipped).toEqual([{ joint: "j1", reason: "suppressed" }]);
    expect(r.placements.get("b")).toBe(where);
    expect(r.dof.loose).toEqual(["b"]);
  });

  it("skips a joint whose reference is lost on either side, and still places the rest", () => {
    const where = randomPlacement(seeded(6), 50);
    const r = solveTree(
      [part("a", IDENTITY_PLACEMENT, true), part("b", where), part("c", where), part("d")],
      [
        joint("j1", "a", "b", { type: "revolute" }, [1], { frameA: null }),
        joint("j2", "a", "c", { type: "revolute" }, [1], { frameB: null }),
        joint("j3", "a", "d", { type: "slider" }, [2]),
      ],
    );
    expect(r.skipped).toEqual([{ joint: "j1", reason: "lostReference" }, { joint: "j2", reason: "lostReference" }]);
    expect(r.placements.get("b")).toBe(where);
    expect(r.placements.get("c")).toBe(where);
    expect(r.placements.get("d")!.move[2]).toBeCloseTo(2, 12);
  });

  it("skips unusable joints with the reason", () => {
    const r = solveTree(
      [part("a", IDENTITY_PLACEMENT, true), part("b")],
      [
        joint("j1", "a", "ghost", { type: "slider" }, [1]),
        joint("j2", "a", "a", { type: "slider" }, [1]),
        joint("j3", "a", "b", { type: "slider" }, [1, 2]),
        joint("j4", "a", "b", { type: "slider" }, [1]),
        joint("j4", "a", "b", { type: "slider" }, [9]),
      ],
    );
    expect(r.skipped).toEqual([
      { joint: "j1", reason: "unknownPart" },
      { joint: "j2", reason: "samePart" },
      { joint: "j3", reason: "invalid", problems: [{ kind: "valueCount", expected: 1, actual: 2 }] },
      { joint: "j4", reason: "duplicateId" },
    ]);
    expect(r.placements.get("b")!.move[2]).toBeCloseTo(1, 12);
  });

  it("ignores a second part with the same id and says so", () => {
    const r = solveTree([part("a", IDENTITY_PLACEMENT, true), part("a")], []);
    expect(r.duplicateParts).toEqual(["a"]);
    expect(r.placements.size).toBe(1);
  });

  it("handles no parts and no joints", () => {
    const r = solveTree([], []);
    expect(r.placements.size).toBe(0);
    expect(r.anchors.noFixedPart).toBe(true);
    expect(r.anchors.assumed).toEqual([]);
  });
});

describe("random trees of 60 parts", () => {
  it("satisfy every joint, for all types, sides and directions", () => {
    for (let seed = 100; seed < 120; seed++) {
      const { parts, joints } = randomTree(seeded(seed), 60);
      const result = solveTree(parts, joints);
      expect(result.used).toHaveLength(59);
      expect(result.loops).toEqual([]);
      expect(result.skipped).toEqual([]);
      expectJointsHold(result, joints);
    }
  });

  it("covers every joint type and both sides in the trees used", () => {
    const seen = new Set<string>();
    let swapped = 0;
    for (let seed = 100; seed < 120; seed++) {
      const { joints } = randomTree(seeded(seed), 60);
      joints.forEach((j) => {
        seen.add(j.spec.type);
        if (Number(j.a.slice(1)) > Number(j.b.slice(1))) swapped++;
      });
    }
    expect([...seen].sort()).toEqual([...JOINT_TYPES].sort());
    expect(swapped).toBeGreaterThan(200);
  });

  it("give the same result however the parts and joints are ordered", () => {
    const r = seeded(7);
    for (let seed = 200; seed < 210; seed++) {
      const { parts, joints } = randomTree(seeded(seed), 60);
      const base = solveTree(parts, joints);
      const order = (m: ReadonlyMap<string, Placement>) => [...m].sort(([x], [y]) => compareIds(x, y));
      for (let i = 0; i < 5; i++) {
        const other = solveTree(shuffle(parts, r), shuffle(joints, r));
        // The same operations in the same order: the numbers are identical, not only close.
        expect(order(other.placements)).toEqual(order(base.placements));
        expect(other.used.map((u) => u.joint)).toEqual(base.used.map((u) => u.joint));
      }
    }
  });

  it("do not depend on which part is the fixed one", () => {
    for (let seed = 300; seed < 308; seed++) {
      const r = seeded(seed);
      const { parts, joints } = randomTree(r, 60);
      const base = solveTree(parts, joints);
      // Fix another part at the placement it got, free the original: the relative placements of all parts stay.
      const pick = `i${1 + Math.floor(r() * 59)}`;
      const reassigned = parts.map((p) => (p.id === pick ? { ...p, placement: base.placements.get(pick)!, fixed: true } : { ...p, fixed: false }));
      const again = solveTree(reassigned, joints);
      for (const [id, p] of base.placements) {
        const q = again.placements.get(id)!;
        expect(placementDeviation(p, q).distance).toBeLessThan(MM);
        expect(placementDeviation(p, q).angle).toBeLessThan(RAD);
      }
    }
  });

  it("stay accurate 10 km and 1000 km from the origin", () => {
    // The error scales with the distance: 1e7 mm * 1.1e-16 = 1.1e-9 mm per step, 1e10 mm * 1.1e-16 = 1.1e-6 mm. Over a chain of up to
    // about 20 steps the bounds 1e-6 mm and 1e-3 mm below keep a margin of about 50.
    for (const [distance, tolerance] of [[1e7, 1e-6], [1e10, 1e-3]] as const) {
      for (let seed = 400; seed < 405; seed++) {
        const near = randomTree(seeded(seed), 60);
        const far: [number, number, number] = [distance, -distance, distance / 2];
        const shift = (p: Placement): Placement => ({ move: [p.move[0] + far[0], p.move[1] + far[1], p.move[2] + far[2]], turn: p.turn });
        const base = solveTree(near.parts, near.joints);
        const moved = solveTree(near.parts.map((p) => ({ ...p, placement: shift(p.placement) })), near.joints);
        for (const [id, p] of base.placements) {
          const q = moved.placements.get(id)!;
          expect(placementDeviation(shift(p), q).distance).toBeLessThan(tolerance);
          expect(placementDeviation(shift(p), q).angle).toBeLessThan(1e-9);
        }
        // The relative position of a part to its parent, which is what the joint defines, stays right too.
        expectJointsHold(moved, near.joints, tolerance);
      }
    }
  });

  it("keeps the placement of a fixed part far from the origin exactly", () => {
    const far = randomPlacement(seeded(8), 10, [3e9, 3e9, 3e9]);
    const r = solveTree([part("a", far, true), part("b")], [joint("j", "a", "b", { type: "revolute" }, [1])]);
    expect(r.placements.get("a")).toBe(far);
  });

  it("measures the time for 60 parts (logged, never asserted)", () => {
    const { parts, joints } = randomTree(seeded(500), 60);
    solveTree(parts, joints); // warm-up
    const runs = 200;
    const start = performance.now();
    let sink = 0;
    for (let i = 0; i < runs; i++) sink += solveTree(parts, joints).used.length;
    const each = (performance.now() - start) / runs;
    console.log(`solveTree, 60 parts and 59 joints: ${each.toFixed(3)} ms per walk (mean of ${runs} runs)`);
    expect(sink).toBe(59 * runs);
  });
});
