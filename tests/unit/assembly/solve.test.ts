import { describe, expect, it } from "vitest";
import type { JointSpec } from "../../../app/src/assembly/joint-types.ts";
import { assemblyCommand, assemblyJoint } from "../../../app/src/assembly/solve-request.ts";
import { planAssembly, solveAssembly, type AssemblyInput } from "../../../app/src/assembly/solve.ts";
import { solveTree, type TreeJoint } from "../../../app/src/assembly/tree.ts";
import type { AssemblyResult, AssemblySolveCommand } from "../../../app/src/engine/generated/protocol.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { at, fourBar, turned } from "./linkage.ts";

/** A link that notes what was asked and answers with the parts and values of the request, changed by `answer`. */
function fakeLink(answer: (c: AssemblySolveCommand) => Partial<AssemblyResult> = () => ({})): { link: Pick<EngineLink, "request">; asked: AssemblySolveCommand[] } {
  const asked: AssemblySolveCommand[] = [];
  const request = (command: AssemblySolveCommand) => {
    asked.push(command);
    const message: AssemblyResult = {
      type: "assemblyResult",
      replyTo: 1,
      status: "solved",
      parts: command.parts.map((p) => ({ id: p.id, place: p.place, dof: p.fixed ? 0 : 1 })),
      joints: command.joints.map((j) => ({ id: j.id, values: j.values, distance: 0, angle: 0 })),
      dof: 1,
      redundant: 3,
      conflicting: [],
      unreached: [],
      iterations: 1,
      timeMs: 0,
      ...answer(command),
    };
    return { id: 1, reply: Promise.resolve({ message, payload: null }) };
  };
  return { link: { request: request as unknown as EngineLink["request"] }, asked };
}

/** The linkage with a door on its coupler, and a chain of its own beside it. */
function mixed(): AssemblyInput {
  const bar = fourBar(0.5);
  return {
    parts: [...bar.parts, { id: "door", placement: turned(0) }, { id: "arm", placement: turned(0) }, { id: "loose", placement: turned(0.3, [1, 2, 3]) }],
    joints: [
      ...bar.joints,
      { id: "j5", a: "coupler", b: "door", frameA: at(45, 0), frameB: at(0, 0), spec: { type: "revolute" }, values: [0.2] },
      { id: "j6", a: "ground", b: "arm", frameA: at(0, 50), frameB: at(0, 0), spec: { type: "cylindrical" }, values: [5, 0.1] },
    ],
  };
}

describe("where an assembly is solved", () => {
  it("asks no engine for a tree, and answers just what the tree walk does", async () => {
    const input = mixed();
    const joints = input.joints.filter((j) => j.id !== "j3");
    const { link, asked } = fakeLink();
    const answer = await solveAssembly({ ...input, joints, drive: new Map([["j1", [0.9]]]) }, link);
    const tree = solveTree(input.parts, joints.map((j) => (j.id === "j1" ? { ...j, values: [0.9] } : j)));
    expect(asked).toEqual([]);
    expect(answer.placements).toEqual(tree.placements);
    expect(answer).toMatchObject({ status: "solved", dof: tree.dof, redundant: 0, conflicting: [], unreached: [] });
    expect(answer.joints.get("j1")).toEqual({ values: [0.9], hits: [], clamped: false, residual: { distance: 0, angle: 0 } });
  });

  it("sends only the group with the loop; the rest is placed by the tree walk", async () => {
    const { link, asked } = fakeLink();
    const answer = await solveAssembly(mixed(), link);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.parts.map((p) => p.id)).toEqual(["ground", "crank", "coupler", "rocker", "door"]);
    expect(asked[0]!.joints.map((j) => j.id)).toEqual(["j1", "j2", "j3", "j4", "j5"]);
    expect([...answer.placements.keys()]).toEqual(["ground", "crank", "coupler", "rocker", "door", "arm", "loose"]);
    expect(answer.joints.get("j6")!.values).toEqual([5, 0.1]);
    // 1 of the engine's group, 2 of the cylindrical joint, 6 of the loose part.
    expect(answer.dof.assembly).toBe(9);
    expect(answer.dof.loose).toEqual(["loose"]);
    expect(answer.redundant).toBe(3);
  });

  it("sends the group a part is dragged in, also when it has no loop", async () => {
    const { link, asked } = fakeLink(() => ({ dragDistance: 0.5 }));
    const input = mixed();
    const tree = { ...input, joints: input.joints.filter((j) => j.id !== "j3") };
    const answer = await solveAssembly({ ...tree, diagnose: false, drag: { part: "arm", point: [1, 0, 0], target: [5, 5, 5] } }, link);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.parts.map((p) => p.id)).toEqual(["ground", "arm"]);
    expect(asked[0]!.drag).toEqual({ part: "arm", point: { x: 1, y: 0, z: 0 }, target: { x: 5, y: 5, z: 5 } });
    expect(asked[0]!.diagnose).toBe(false);
    expect(answer.dragDistance).toBe(0.5);
  });

  it("does not ask for a part that stands still or is not there", () => {
    const tree = { ...mixed(), joints: mixed().joints.filter((j) => j.id !== "j3") };
    for (const part of ["ground", "nobody"]) expect(planAssembly({ ...tree, drag: { part, point: [0, 0, 0], target: [9, 9, 9] } }).ask).toBeNull();
  });

  it("treats the first part as fixed when none is, in both ways", () => {
    const input = mixed();
    const plan = planAssembly({ ...input, parts: input.parts.map((p) => ({ ...p, fixed: false })) });
    expect(plan.tree.anchors).toMatchObject({ assumed: ["ground"], noFixedPart: true });
    expect(plan.ask!.parts.filter((p) => p.fixed).map((p) => p.id)).toEqual(["ground"]);
  });

  it("leaves out what the tree walk leaves out", () => {
    const input = mixed();
    const broken: TreeJoint = { id: "j7", a: "rocker", b: "gone", frameA: at(0, 0), frameB: at(0, 0), spec: { type: "rigid" }, values: [] };
    const plan = planAssembly({ ...input, joints: [...input.joints, broken, input.joints[0]!] });
    expect(plan.tree.skipped.map((s) => s.joint)).toContain("j7");
    expect(plan.ask!.joints.map((j) => j.id)).toEqual(["j1", "j2", "j3", "j4", "j5"]);
  });

  it("keeps the placement object of a part that did not move", async () => {
    const input = mixed();
    const answer = await solveAssembly(input, fakeLink().link);
    expect(answer.placements.get("crank")).toBe(input.parts[1]!.placement);
  });

  it("tells a limit that was reached, and that a wanted value was cut to it", async () => {
    const input = mixed();
    const limited = input.joints.map((j): TreeJoint => (j.id === "j5" ? { ...j, spec: { type: "revolute", limits: [{ max: 1 }] } } : j));
    const { link } = fakeLink((c) => ({ joints: c.joints.map((j) => ({ id: j.id, values: j.id === "j5" ? [1] : j.values, distance: 0, angle: 0 })) }));
    const answer = await solveAssembly({ ...input, joints: limited, drive: new Map([["j5", [4]]]) }, link);
    expect(answer.joints.get("j5")).toMatchObject({ values: [1], clamped: true });
    expect(answer.joints.get("j5")!.hits).toMatchObject([{ excess: 3 }]);
    expect(answer.joints.get("j1")).toMatchObject({ clamped: false, hits: [] });
  });

  it("gives no number of motions when joints contradict each other", async () => {
    const conflicting = [{ joint: "j3", distance: 2, angle: 0 }];
    const { link } = fakeLink((c) => ({ status: "contradictory", dof: undefined, redundant: undefined, conflicting, parts: c.parts.map((p) => ({ id: p.id, place: p.place })) }));
    const answer = await solveAssembly(mixed(), link);
    expect(answer).toMatchObject({ status: "contradictory", conflicting });
    expect(answer.dof.assembly).toBeNull();
    expect(answer.dof.perPart.has("crank")).toBe(false);
  });
});

describe("the request", () => {
  const joint = (spec: JointSpec, values: number[]): TreeJoint => ({ id: "j1", a: "a", b: "b", frameA: at(1, 2, 3), frameB: at(0, 0), spec, values });

  it("says only what differs from the defaults", () => {
    expect(assemblyJoint(joint({ type: "slider" }, [4]))).toEqual({
      id: "j1",
      type: "slider",
      a: "a",
      b: "b",
      frameA: { origin: { x: 1, y: 2, z: 3 }, z: { x: 0, y: 0, z: 1 }, x: { x: 1, y: 0, z: 0 } },
      frameB: { origin: { x: 0, y: 0, z: 0 }, z: { x: 0, y: 0, z: 1 }, x: { x: 1, y: 0, z: 0 } },
      values: [4],
    });
    expect(assemblyCommand({ parts: [], joints: [] })).toEqual({ type: "assembly.solve", parts: [], joints: [] });
  });

  it("names the driven values by their index and gives one limit for each value", () => {
    const j = assemblyJoint(joint({ type: "planar", flip: true, offset: 2, angle: 0.5, limits: [{ min: 0, rest: 3 }] }, [1, 2, 3]), [null, 7, null]);
    expect(j).toMatchObject({ flip: true, offset: 2, angle: 0.5, drive: [{ index: 1, value: 7 }], limits: [{ min: 0 }, {}, {}] });
    expect(j.limits![0]).toEqual({ min: 0 });
  });

  it("sends the kept position of an as-built joint instead of offset and angle", () => {
    const j = assemblyJoint(joint({ type: "rigid", offset: 4, asBuilt: turned(0, [1, 1, 1]) }, []));
    expect(j.asBuilt).toEqual({ move: { x: 1, y: 1, z: 1 }, turn: { x: 0, y: 0, z: 0, w: 1 } });
    expect(j).not.toHaveProperty("offset");
  });
});
