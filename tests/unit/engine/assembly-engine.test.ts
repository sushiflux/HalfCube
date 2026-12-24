// The two ways an assembly is solved against each other, with the real engine: a tree gives the same placements by the tree walk of the application and by
// the engine, and loops come back through solveAssembly as the formula of the linkage says.
import { afterAll, beforeAll, expect, it } from "vitest";
import { JOINT_TYPES, type JointSpec } from "../../../app/src/assembly/joint-types.ts";
import { placementDeviation } from "../../../app/src/assembly/placement.ts";
import { askAssembly } from "../../../app/src/assembly/solve-request.ts";
import { solveAssembly, type AssemblyInput } from "../../../app/src/assembly/solve.ts";
import { solveTree, type TreeJoint, type TreePart } from "../../../app/src/assembly/tree.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { between, randomFrame, randomPlacement, randomSpec, randomValues, seeded, type Random } from "../assembly/helpers.ts";
import { at, barAngles, fourBar, tower, turned } from "../assembly/linkage.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

/** A random tree in which part k hangs on an earlier one; limits on some joints, so the cut of a value is compared too. */
function randomTree(r: Random, count: number): { parts: TreePart[]; joints: TreeJoint[] } {
  const parts: TreePart[] = [{ id: "i0", placement: randomPlacement(r, 300), fixed: true }];
  const joints: TreeJoint[] = [];
  for (let k = 1; k < count; k++) {
    parts.push({ id: `i${k}`, placement: randomPlacement(r, 300) });
    const parent = `i${Math.floor(r() * k)}`;
    const base = randomSpec(r, JOINT_TYPES[k % JOINT_TYPES.length]);
    const values = randomValues(r, base.type);
    const limited = r() < 0.3 && base.type !== "rigid";
    const spec: JointSpec = !limited
      ? base
      : base.type === "ball"
        ? { ...base, ball: { cone: between(r, 0.2, 1), twistMin: -0.5, twistMax: 0.5 } }
        : { ...base, limits: values.map(() => ({ min: -1, max: 1 })) };
    const swap = r() < 0.5;
    joints.push({ id: `j${k}`, a: swap ? `i${k}` : parent, b: swap ? parent : `i${k}`, frameA: randomFrame(r, 100), frameB: randomFrame(r, 100), spec, values });
  }
  return { parts, joints };
}

describeUnless(skipUnlessNativeRelease, "assemblies in the engine", () => {
  let engine: TestEngine;
  let link: EngineLink;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    link = realLink(engine);
  }, 60_000);
  afterAll(async () => {
    await engine.client.stop();
  });

  it("gives a tree the same placements, values and degrees of freedom as the tree walk", async () => {
    const r = seeded(41);
    for (let round = 0; round < 40; round++) {
      const { parts, joints } = randomTree(r, 2 + Math.floor(r() * 14));
      const tree = solveTree(parts, joints);
      const solved = await askAssembly(link, { parts, joints });
      expect(solved.status).toBe("solved");
      for (const p of solved.parts) {
        const { move, turn } = p.place;
        const d = placementDeviation(tree.placements.get(p.id)!, { move: [move.x, move.y, move.z], turn: [turn.x, turn.y, turn.z, turn.w] });
        expect(d.distance).toBeLessThan(1e-8);
        expect(d.angle).toBeLessThan(1e-7);
        expect(p.dof).toBe(tree.dof.perPart.get(p.id));
      }
      expect(solved.dof).toBe(tree.dof.assembly);
      for (const j of solved.joints) tree.used.find((u) => u.joint === j.id)!.values.forEach((v, i) => expect(Math.abs(v - j.values[i]!)).toBeLessThan(1e-8));
    }
  }, 60_000);

  it("drives a linkage through solveAssembly and moves what hangs on it", async () => {
    let { parts, joints } = fourBar(0.4);
    parts = [...parts, { id: "door", placement: turned(0) }];
    joints = [...joints, { id: "j5", a: "coupler", b: "door", frameA: at(45, 0), frameB: at(0, 0), spec: { type: "revolute" }, values: [0.2] }];
    for (let i = 1; i <= 12; i++) {
      const theta = 0.4 + (2 * Math.PI * i) / 12;
      const answer = await solveAssembly({ parts, joints, drive: new Map([["j1", [theta]]]) }, link);
      expect(answer.status).toBe("redundant");
      expect(answer.dof.assembly).toBe(2);
      expect(answer.joints.get("j1")!.values).toEqual([theta]);
      expect(answer.joints.get("j5")!.values).toEqual([0.2]);
      const off = answer.joints.get("j4")!.values[0]! - barAngles(theta).rocker;
      expect(Math.abs(off - 2 * Math.PI * Math.round(off / (2 * Math.PI)))).toBeLessThan(1e-9);
      parts = parts.map((p) => ({ ...p, placement: answer.placements.get(p.id)! }));
      joints = joints.map((j) => ({ ...j, values: answer.joints.get(j.id)!.values }));
    }
  });

  it("drags a part of a chain the same way whatever the order of the lists", async () => {
    const { parts, joints } = tower(4);
    const input: AssemblyInput = { parts, joints, drag: { part: "p12", point: [0, 0, 0], target: [60, 150, 0] } };
    const forward = await solveAssembly(input, link);
    const backward = await solveAssembly({ ...input, parts: [...parts].reverse(), joints: [...joints].reverse() }, link);
    for (const [id, placement] of forward.placements) expect(backward.placements.get(id)).toEqual(placement);
    expect(forward.dragDistance).toBeLessThan(1e-5);
  });

  it("names the joints that contradict each other", async () => {
    const { parts, joints } = fourBar(0.4);
    const answer = await solveAssembly({ parts, joints: joints.map((j) => (j.id === "j3" ? { ...j, frameB: at(500, 0) } : j)) }, link);
    expect(answer.status).toBe("contradictory");
    expect(answer.conflicting.map((c) => c.joint)).toEqual(["j1", "j2", "j3", "j4"]);
    expect(answer.placements.get("rocker")).toBe(parts[3]!.placement);
  });

  it("sends and answers only what the protocol allows", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
