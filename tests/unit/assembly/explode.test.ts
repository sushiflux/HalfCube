import { describe, expect, it } from "vitest";
import { makeFrame, type Frame } from "../../../app/src/assembly/frame.ts";
import { displacementsAt, EXPLODE_FACTOR, explode, guideLinesOf, hangingOn, jointExplodeAxis, planExplosion, TURN_AXIS_SHARE, type ExplodeAxis, type ExplodeJoint, type ExplodePart } from "../../../app/src/assembly/explode.ts";
import type { JointSpec } from "../../../app/src/assembly/joint-types.ts";
import { dot, length, sub, type Vec3 } from "../../../app/src/viewport/math.ts";
import { quatAxisAngle } from "../../../app/src/viewport/rotation.ts";

const part = (id: string, centre: Vec3, half: Vec3 | number, over: Partial<ExplodePart> = {}): ExplodePart => ({ id, parent: null, centre, half: typeof half === "number" ? [half, half, half] : half, ...over });
const line = (direction: Vec3, point: Vec3 = [0, 0, 0], turns = false): ExplodeAxis => ({ direction, point, turns });
const joint = (id: string, a: string | null, b: string | null, axis: ExplodeAxis | null, over: Partial<ExplodeJoint> = {}): ExplodeJoint => ({ id, a, b, axis, ...over });
const size = (p: ExplodePart): number => length(p.half);
const scaled = (a: Vec3, by: number): Vec3 => [a[0] * by, a[1] * by, a[2] * by];
const plus = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** The gap between the boxes of two things after they moved: the widest one over the three axes; below 0 they overlap. */
const gap = (a: ExplodePart, b: ExplodePart, moved: Map<string, Vec3>): number => {
  const ca = plus(a.centre, moved.get(a.id)!);
  const cb = plus(b.centre, moved.get(b.id)!);
  return Math.max(...[0, 1, 2].map((i) => Math.abs(ca[i]! - cb[i]!) - a.half[i]! - b.half[i]!));
};
const frame = (axis: Vec3): Frame => {
  const f = makeFrame([0, 0, 0], axis);
  if (!f.ok) throw new Error("frame");
  return f.frame;
};
/** How far two vectors are from each other. */
const off = (a: Vec3, b: Vec3): number => length(sub(a, b));
const get = (m: Map<string, Vec3>, id: string): Vec3 => m.get(id)!;

describe("jointExplodeAxis", () => {
  const spec = (type: JointSpec["type"]): JointSpec => ({ type });
  it("takes Z of the frame for pins, rails and faces and X for the slot of a pin-slot", () => {
    expect(jointExplodeAxis(spec("revolute"), frame([0, 1, 0]))).not.toBeNull();
    expect(off(jointExplodeAxis(spec("revolute"), frame([0, 1, 0]))!.direction, [0, 1, 0])).toBeLessThanOrEqual(1e-9);
    expect(off(jointExplodeAxis(spec("slider"), frame([1, 0, 0]))!.direction, [1, 0, 0])).toBeLessThanOrEqual(1e-9);
    const slot = jointExplodeAxis(spec("pinSlot"), frame([0, 0, 1]))!.direction;
    expect(Math.abs(dot(slot, [0, 0, 1]))).toBeLessThan(1e-12);
    expect(length(slot)).toBeCloseTo(1, 12);
  });
  it("gives no direction for planar and ball joints", () => {
    expect(jointExplodeAxis(spec("planar"), frame([0, 0, 1]))).toBeNull();
    expect(jointExplodeAxis(spec("ball"), frame([0, 0, 1]))).toBeNull();
  });
  it("follows the world placement of part A", () => {
    const turned = { move: [5, 0, 0] as Vec3, turn: quatAxisAngle([1, 0, 0], Math.PI / 2) };
    const axis = jointExplodeAxis(spec("slider"), frame([0, 0, 1]), turned)!;
    expect(length(axis.direction)).toBeCloseTo(1, 12);
    expect(off(axis.direction, [0, -1, 0])).toBeLessThanOrEqual(1e-12);
    expect(off(axis.point, [5, 0, 0])).toBeLessThanOrEqual(1e-12);
  });
  it("says of the revolute joint alone that its parts only turn", () => {
    const turns = (["rigid", "revolute", "slider", "cylindrical", "pinSlot"] as const).filter((type) => jointExplodeAxis(spec(type), frame([0, 0, 1]))!.turns);
    expect(turns).toEqual(["revolute"]);
  });
});

describe("bodies", () => {
  // A board on each side of a part, a floor, a lid, a back and a shelf, all touching.
  const boards = [
    part("b1", [-216, 0, 319], [9, 190, 259]),
    part("b2", [216, 0, 319], [9, 190, 259]),
    part("b3", [0, 0, 69], [207, 190, 9]),
    part("b4", [0, 0, 587], [230, 195, 9]),
    part("b5", [0, 184, 319], [207, 6, 241]),
    part("b6", [0, -6, 409], [207, 184, 9]),
  ];
  const pairs = boards.flatMap((a, i) => boards.slice(i + 1).map((b) => [a, b] as const));

  it("without a part around them move away from the middle of all, in proportion to their distance from it", () => {
    const r = explode(boards, [], 1);
    const middle = boards.reduce<Vec3>((sum, b) => [sum[0] + b.centre[0] / 6, sum[1] + b.centre[1] / 6, sum[2] + b.centre[2] / 6], [0, 0, 0]);
    for (const b of boards) expect(off(get(r, b.id), sub(b.centre, middle).map((v) => v * EXPLODE_FACTOR) as unknown as Vec3)).toBeLessThanOrEqual(1e-9);
  });
  it("that touch come apart, every pair of them, at every position of the slider", () => {
    const together = displacementsAt(planExplosion(boards, []), 0);
    const touching = pairs.filter(([a, b]) => gap(a, b, together) >= 0);
    expect(touching.length).toBeGreaterThan(5);
    for (const t of [0.05, 0.5, 1]) {
      const r = explode(boards, [], t);
      for (const [a, b] of touching) expect(gap(a, b, r)).toBeGreaterThan(1);
    }
  });
  it("of a part move with the part and spread within it", () => {
    const inPart = [part("i1", [0, 0, 0], 100, { fixed: true }), part("i2", [500, 0, 0], 60), part("b1", [470, 0, 0], 30, { parent: "i2" }), part("b2", [530, 0, 0], 30, { parent: "i2" })];
    const r = explode(inPart, [], 1);
    expect(off(get(r, "i2"), [500 * EXPLODE_FACTOR, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(off(sub(get(r, "b1"), get(r, "i2")), [-30 * EXPLODE_FACTOR, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(off(sub(get(r, "b2"), get(r, "i2")), [30 * EXPLODE_FACTOR, 0, 0])).toBeLessThanOrEqual(1e-9);
  });
  it("of a fixed part spread as well, while the part as a whole stays", () => {
    const fixed = [part("i1", [0, 0, 300], 300, { fixed: true }), part("i2", [0, -400, 300], 50), ...boards.map((b) => ({ ...b, parent: "i1" }))];
    const r = explode(fixed, [], 1);
    expect(off(get(r, "i1"), [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    for (const b of boards) expect(length(get(r, b.id))).toBeGreaterThan(1);
  });
  it("the only one of a part stays with it", () => {
    const r = explode([part("i1", [0, 0, 0], 10, { fixed: true }), part("i2", [50, 0, 0], 10), part("b1", [50, 0, 0], 10, { parent: "i2" })], [], 1);
    expect(off(get(r, "b1"), get(r, "i2"))).toBeLessThanOrEqual(0);
  });
});

describe("something small on something big", () => {
  const leaf = part("b1", [0, -199, 238], [206, 9, 159]);
  const handle = part("b2", [-168, -217, 240], [8, 9, 50]);
  // The leaf and the handle of a door, as the bodies of one part.
  const door = explode([leaf, handle], [], 1);
  // A drawer: front, two sides, back, bottom and the bar on the front.
  const box = [part("b3", [0, -199, 498], [206, 9, 79]), part("b4", [-190, -20, 498], [6, 170, 60]), part("b5", [190, -20, 498], [6, 170, 60]), part("b6", [0, 144, 498], [184, 6, 60]), part("b7", [0, -20, 443], [184, 158, 3])];
  const bar = part("b8", [0, -217, 498], [60, 9, 8]);
  const drawer = explode([...box, bar], [], 1);
  const straight = (r: Map<string, Vec3>, small: ExplodePart, big: ExplodePart): Vec3 => sub(get(r, small.id), get(r, big.id));

  it("door: the handle comes straight off the leaf, with a wide gap, and the leaf stays as if it were alone", () => {
    const d = straight(door, handle, leaf);
    expect(off([d[0], d[2], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[1]).toBeCloseTo(-EXPLODE_FACTOR * (size(leaf) + size(handle)), 9);
    expect(gap(leaf, handle, door)).toBeGreaterThan(50);
    expect(get(door, "b1")).toEqual([0, 0, 0]);
  });
  it("drawer: the bar goes with the front and further out", () => {
    const d = straight(drawer, bar, box[0]!);
    expect(off([d[0], d[2], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[1]).toBeLessThan(-50);
    expect(gap(box[0]!, bar, drawer)).toBeGreaterThan(50);
  });
  it("the other bodies spread as if the small one were not there", () => {
    const without = explode(box, [], 1);
    for (const b of box) expect(off(get(drawer, b.id), get(without, b.id))).toBeLessThanOrEqual(0);
  });
  it("the boards of a carcass are not small, thin ones, a wide top and a thin back included", () => {
    const carcass = [part("b1", [-216, 0, 319], [9, 190, 259]), part("b2", [216, 0, 319], [9, 190, 259]), part("b3", [0, 0, 69], [207, 190, 9]), part("b4", [0, 0, 597], [1000, 300, 19]), part("b5", [0, 188, 319], [207, 1.5, 241]), part("b6", [0, -6, 409], [207, 184, 9])];
    const plan = planExplosion(carcass, []);
    expect(plan.entries.every((e) => e.source === "centre" && e.partner === null)).toBe(true);
    const middle = scaled(carcass.reduce<Vec3>((sum, b) => plus(sum, b.centre), [0, 0, 0]), 1 / carcass.length);
    for (const e of plan.entries) expect(off(e.own, scaled(sub(carcass.find((b) => b.id === e.id)!.centre, middle), EXPLODE_FACTOR))).toBeLessThanOrEqual(1e-9);
  });
  const on = (parts: readonly ExplodePart[], id: string, joints: readonly ExplodeJoint[] = []): string | null => planExplosion(parts, joints).entries.find((e) => e.id === id)!.partner;
  it("of several big ones the nearest counts, on a tie the biggest, then the order of the ids", () => {
    const knob = part("b9", [0, 0, 0], 5);
    const left = (id: string, room: number, half = 50): ExplodePart => part(id, [-5 - room - half, 0, 0], half);
    const right = (id: string, room: number, half = 50): ExplodePart => part(id, [5 + room + half, 0, 0], half);
    expect(on([knob, left("b1", 4), right("b2", 1)], "b9")).toBe("b2");
    expect(on([knob, left("b1", 1), right("b2", 1, 60)], "b9")).toBe("b2");
    expect(on([knob, left("b1", 1), right("b2", 1)], "b9")).toBe("b1");
    expect(on([knob, right("b1", 1), left("b2", 1)], "b9")).toBe("b1");
  });
  it("belongs to nothing when its centre lies inside, beside a corner or too far away, when it is not small, fixed or has a joint", () => {
    const big = part("b1", [0, 0, 0], 50);
    const other = part("b3", [500, 0, 0], 50);
    const knob = (centre: Vec3, over: Partial<ExplodePart> = {}, half = 5): ExplodePart => part("b2", centre, half, over);
    expect(on([big, other, knob([0, 0, 55])], "b2")).toBe("b1");
    expect(on([big, other, knob([0, 0, 48])], "b2")).toBeNull();
    expect(on([big, other, knob([0, 55, 55])], "b2")).toBeNull();
    expect(on([big, other, knob([0, 0, 70])], "b2")).toBeNull();
    expect(on([big, other, knob([0, 0, 80], {}, 30)], "b2")).toBeNull();
    expect(on([big, other, knob([0, 0, 55], { fixed: true })], "b2")).toBeNull();
    expect(on([big, other, knob([0, 0, 55])], "b2", [joint("j1", "b3", "b2", line([1, 0, 0]))])).toBe("b3");
  });
  it("a chain adds up: the screw goes with the handle, the handle with the door", () => {
    const screw = part("b3", [-168, -229, 240], [2, 3, 2]);
    const r = explode([leaf, handle, screw], [], 1);
    expect(on([leaf, handle, screw], "b3")).toBe("b2");
    expect(off(get(r, "b2"), get(door, "b2"))).toBeLessThanOrEqual(1e-9);
    expect(gap(handle, screw, r)).toBeGreaterThan(15);
  });
  it("dragging the front takes the bar with it, dragging the bar moves it alone", () => {
    const front = box[0]!;
    const all = [...box, bar];
    expect(hangingOn(planExplosion(all, []), front.id)).toEqual([bar.id]);
    const byFront = explode(all.map((p) => (p === front ? { ...p, offset: [0, -80, 0] as Vec3 } : p)), [], 1);
    for (const p of all) expect(off(sub(get(byFront, p.id), get(drawer, p.id)), p === front || p === bar ? [0, -80, 0] : [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    const byBar = explode(all.map((p) => (p === bar ? { ...p, offset: [0, -80, 0] as Vec3 } : p)), [], 1);
    for (const p of all) expect(off(sub(get(byBar, p.id), get(drawer, p.id)), p === bar ? [0, -80, 0] : [0, 0, 0])).toBeLessThanOrEqual(1e-9);
  });
});

describe("the direction a turning joint gives", () => {
  const block = part("i1", [0, 0, 0], [100, 100, 100], { fixed: true });
  const turning = (p: ExplodePart, point: Vec3, direction: Vec3): Vec3 => get(explode([block, p], [joint("j1", "i1", p.id, line(direction, point, true))], 1), p.id);

  it("bolt: out of its hole along the axis", () => {
    const d = turning(part("i2", [40, 20, 110], [8, 8, 40]), [40, 20, 100], [0, 0, 1]);
    expect(off([d[0], d[1], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[2]).toBeGreaterThan(100);
  });
  it("wheel: off the axle along the axis, whichever way the axis points", () => {
    const wheel = part("i2", [130, -60, -80], [20, 90, 90]);
    for (const direction of [[1, 0, 0], [-1, 0, 0]] as Vec3[]) {
      const d = turning(wheel, [100, -60, -80], direction);
      expect(off([0, d[1], d[2]], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
      expect(d[0]).toBeGreaterThan(100);
    }
  });
  it("door: straight away from the cabinet, not along the hinge", () => {
    const door = part("i2", [0, -109, 0], [100, 9, 100]);
    const d = turning(door, [-100, -100, 0], [0, 0, 1]);
    expect(off([d[0], d[2], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[1]).toBeLessThan(-100);
  });
  it("a tall narrow door is a door too: what counts is how far it reaches across the axis, not how tall it is", () => {
    const d = turning(part("i2", [0, -109, 0], [60, 9, 900]), [-60, -100, 0], [0, 0, 1]);
    expect(Math.abs(d[2])).toBeLessThan(1e-9);
    expect(d[1]).toBeLessThan(-100);
  });
  it("lid: up and back from the box, across the hinge", () => {
    const d = turning(part("i2", [0, 0, 105], [100, 100, 5]), [0, 100, 100], [1, 0, 0]);
    expect(off([d[0], d[1], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[2]).toBeGreaterThan(100);
  });
  it("the border lies half way between the middle and the edge", () => {
    const at = (share: number): Vec3 => turning(part("i2", [0, -130, 0], [100, 0, 20]), [share * 100, -130, 0], [0, 0, 1]);
    expect(Math.abs(at(TURN_AXIS_SHARE - 0.01)[2])).toBeGreaterThan(1);
    expect(Math.abs(at(TURN_AXIS_SHARE + 0.01)[2])).toBeLessThan(1e-9);
  });
  it("a part on the same line as its partner moves away from the axis", () => {
    const d = turning(part("i2", [0, 0, 150], [80, 5, 20]), [-80, 0, 100], [0, 0, 1]);
    expect(d[0]).toBeGreaterThan(100);
    expect(Math.abs(d[2])).toBeLessThan(1e-9);
  });
  it("a slider goes along its rail however far away the rail is", () => {
    const parts = [block, part("i2", [0, -40, 0], [90, 60, 20])];
    const d = get(explode(parts, [joint("j1", "i1", "i2", line([0, 1, 0], [90, 0, 0]))], 1), "i2");
    expect(off([d[0], d[2], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[1]).toBeLessThan(-100);
  });
});

describe("drawer", () => {
  const parts = [part("i1", [0, 0, 0], 230, { fixed: true }), part("i2", [0, 100, 0], 90)];
  it("slides out along the rail, away from the cabinet, by a distance made of the size of both", () => {
    const d = get(explode(parts, [joint("j1", "i1", "i2", line([0, 1, 0]))], 1), "i2");
    expect(off([d[0], d[2], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(d[1]).toBeCloseTo(EXPLODE_FACTOR * (size(parts[0]!) + size(parts[1]!)), 9);
    // The same joint with the axis the other way round and the sides swapped gives the same motion.
    expect(off(get(explode(parts, [joint("j1", "i2", "i1", line([0, -1, 0]))], 1), "i2"), d)).toBeLessThanOrEqual(1e-9);
  });
  it("goes the other way when the drawer lies on the other side of the cabinet centre", () => {
    const back = explode([parts[0]!, part("i2", [0, -100, 0], 90)], [joint("j1", "i1", "i2", line([0, 1, 0]))], 1);
    expect(get(back, "i2")[1]).toBeLessThan(0);
  });
  it("a part held only by the geometry of the space slides along its joint", () => {
    const held = explode([part("i1", [0, 0, 50], 100), part("i2", [200, 0, 0], 100)], [joint("j1", null, "i1", line([0, 0, 1]))], 1);
    const d = get(held, "i1");
    expect(d[2]).toBeGreaterThan(1);
    expect(Math.abs(d[0]) + Math.abs(d[1])).toBeLessThan(1e-9);
  });
  it("a chain of joints adds up along the chain", () => {
    const chain = [part("i1", [0, 0, 0], 100, { fixed: true }), part("i2", [0, 0, 100], 100), part("i3", [0, 0, 200], 100)];
    const r = explode(chain, [joint("j1", "i1", "i2", line([0, 0, 1])), joint("j2", "i2", "i3", line([0, 0, 1]))], 1);
    expect(get(r, "i3")[2]).toBeCloseTo(2 * get(r, "i2")[2], 9);
    expect(get(r, "i2")[2]).toBeGreaterThan(0);
  });
  it("without a fixed part the biggest of the group moves like one without a joint, and the others with it", () => {
    const free = [part("i1", [0, 0, 0], 100), part("i2", [0, 0, 120], 20), part("i3", [600, 0, 0], 50)];
    const r = explode(free, [joint("j1", "i1", "i2", line([0, 0, 1]))], 1);
    expect(get(r, "i1")[0]).toBeLessThan(-1);
    expect(get(r, "i2")[0]).toBeCloseTo(get(r, "i1")[0], 9);
    expect(get(r, "i2")[2]).toBeGreaterThan(get(r, "i1")[2] + 1);
  });
  it("a joint inside a part does not join the part itself, and one into a part joins the part that holds the side", () => {
    const nested = [part("i1", [0, 0, 0], 100, { fixed: true }), part("h2", [0, 0, 200], 50), part("i3", [0, 0, 180], 20, { parent: "h2" }), part("i4", [0, 0, 220], 20, { parent: "h2" })];
    const r = explode(nested, [joint("j1", "i1", "i3", line([0, 1, 0])), joint("j2", "h2", "i4", line([1, 0, 0]))], 1);
    expect(get(r, "h2")[1]).toBeGreaterThan(1);
    expect(get(r, "i3")[1]).toBeCloseTo(get(r, "h2")[1], 9);
    expect(get(r, "i4")[0]).toBe(0);
  });
});

describe("nested group", () => {
  // The group i1 (with the parts i2 and i3 inside) lies beside the fixed base i4.
  const parts = [
    part("i4", [0, 0, 0], 100, { fixed: true }),
    part("i1", [600, 0, 0], 150),
    part("i2", [550, 0, 0], 50, { parent: "i1" }),
    part("i3", [650, 0, 0], 50, { parent: "i1" }),
  ];
  const full = explode(parts, [], 1);
  it("children move with their parent plus their own displacement", () => {
    const plan = planExplosion(parts, []);
    const own = new Map(plan.entries.map((e) => [e.id, e.own] as const));
    expect(off(get(full, "i1"), own.get("i1")!)).toBeLessThanOrEqual(1e-9);
    expect(off(get(full, "i2"), [own.get("i1")![0] + own.get("i2")![0], own.get("i1")![1] + own.get("i2")![1], own.get("i1")![2] + own.get("i2")![2]])).toBeLessThanOrEqual(1e-9);
    // Inside the group the two parts move apart from each other, in the direction of the x axis.
    expect(get(full, "i2")[0] - get(full, "i1")[0]).toBeLessThan(0);
    expect(get(full, "i3")[0] - get(full, "i1")[0]).toBeGreaterThan(0);
  });
  it("a fixed parent keeps its children's level but not the children's own spread", () => {
    const fixedGroup = explode(parts.map((p) => (p.id === "i1" ? { ...p, fixed: true } : p)), [], 1);
    expect(off(get(fixedGroup, "i1"), [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(get(fixedGroup, "i2")[0]).toBeLessThan(0);
  });
  it("two levels fit into each other: what touches across them comes apart as well", () => {
    const touching = [part("h1", [-100, 0, 0], 100), part("h2", [100, 0, 0], 100), part("b1", [-50, 0, 0], [50, 100, 100], { parent: "h1" }), part("b2", [-150, 0, 0], [50, 100, 100], { parent: "h1" }), part("b3", [50, 0, 0], [50, 100, 100], { parent: "h2" }), part("b4", [150, 0, 0], [50, 100, 100], { parent: "h2" })];
    const r = explode(touching, [], 1);
    expect(gap(touching[2]!, touching[4]!, r)).toBeGreaterThan(1);
  });
  it("a damaged parent chain does not hang or throw", () => {
    const circle = [part("i1", [0, 0, 0], 1, { parent: "i2" }), part("i2", [10, 0, 0], 1, { parent: "i1" })];
    expect([...explode(circle, [], 1).keys()].sort()).toEqual(["i1", "i2"]);
  });
});

describe("coinciding centres", () => {
  const parts = [part("i1", [0, 0, 0], 100, { fixed: true }), part("i2", [0, 0, 0], 50), part("i3", [0, 0, 0], 50)];
  it("use the fixed axis, one above the other, and the fixed or the biggest one stays", () => {
    const r = explode(parts, [], 1);
    expect(off(get(r, "i1"), [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    const a = get(r, "i2");
    const b = get(r, "i3");
    expect(off([a[0], a[1], 0], [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(a[2]).toBeGreaterThan(0);
    expect(b[2]).toBeCloseTo(2 * a[2], 9);
  });
  it("a body in the very middle of others stays there, its neighbours leave it", () => {
    const plates = [part("b1", [0, 0, -10], [50, 50, 5]), part("b2", [0, 0, 0], [50, 50, 5]), part("b3", [0, 0, 10], [50, 50, 5])];
    const r = explode(plates, [], 1);
    expect(off(get(r, "b2"), [0, 0, 0])).toBeLessThanOrEqual(1e-9);
    expect(get(r, "b1")[2]).toBeLessThan(-1);
    expect(get(r, "b3")[2]).toBeGreaterThan(1);
  });
  it("a lone part has nothing to explode away from", () => {
    expect(get(explode([part("i1", [3, 4, 5], 10)], [], 1), "i1")).toEqual([0, 0, 0]);
  });
});

describe("the slider", () => {
  const parts = [
    part("i1", [0, 0, 0], 200, { fixed: true }),
    part("i2", [100, 0, 0], 50),
    part("i3", [0, 120, 0], 50, { offset: [0, 0, 80] }),
    part("i4", [-90, 0, 40], 40, { parent: "i2" }),
  ];
  const joints = [joint("j1", "i1", "i3", line([0, 1, 0]))];
  const plan = planExplosion(parts, joints);

  it("t = 0 is the identity for every part, also with stored offsets", () => {
    const r = displacementsAt(plan, 0);
    for (const p of parts) expect(get(r, p.id)).toEqual([0, 0, 0]);
  });
  it("is linear and therefore never goes back as t grows", () => {
    const steps = Array.from({ length: 21 }, (_, i) => i / 20);
    let before = new Map<string, number>(parts.map((p) => [p.id, 0]));
    for (const t of steps) {
      const r = displacementsAt(plan, t);
      for (const p of parts) {
        const l = length(get(r, p.id));
        expect(l).toBeGreaterThanOrEqual(before.get(p.id)! - 1e-9);
        expect(off(get(r, p.id), [get(displacementsAt(plan, 1), p.id)[0] * t, get(displacementsAt(plan, 1), p.id)[1] * t, get(displacementsAt(plan, 1), p.id)[2] * t])).toBeLessThanOrEqual(1e-9);
      }
      before = new Map(parts.map((p) => [p.id, length(get(r, p.id))]));
    }
  });
  it("adds the stored offset, scaled by t, and ignores it on a fixed part", () => {
    const plain = displacementsAt(planExplosion(parts.map((p) => ({ ...p, offset: undefined })), joints), 0.5);
    const withOffset = displacementsAt(plan, 0.5);
    expect(off(sub(get(withOffset, "i3"), get(plain, "i3")), [0, 0, 40])).toBeLessThanOrEqual(1e-9);
    const fixedWithOffset = displacementsAt(planExplosion([{ ...parts[0]!, offset: [9, 9, 9] }], []), 1);
    expect(get(fixedWithOffset, "i1")).toEqual([0, 0, 0]);
  });
  it("clamps t to 0..1 and treats a non-number as 0", () => {
    expect(off(get(displacementsAt(plan, 7), "i2"), get(displacementsAt(plan, 1), "i2"))).toBeLessThanOrEqual(0);
    expect(get(displacementsAt(plan, -1), "i2")).toEqual([0, 0, 0]);
    expect(get(displacementsAt(plan, Number.NaN), "i2")).toEqual([0, 0, 0]);
  });
  it("is deterministic", () => {
    expect(explode(parts, joints, 0.37)).toEqual(explode(parts, joints, 0.37));
  });
});

describe("an offset set by hand", () => {
  // The arm hangs on the block, the hand on the arm; the lamp hangs on nothing.
  const at = (offset?: Vec3): ExplodePart[] => [part("i1", [0, 0, 0], 100, { fixed: true }), part("i2", [0, 0, 150], 50, offset ? { offset } : {}), part("i3", [0, 0, 250], 50), part("i4", [300, 0, 0], 50), part("b1", [0, 0, 240], 20, { parent: "i3" }), part("b2", [0, 0, 260], 20, { parent: "i3" })];
  const joints = [joint("j1", "i1", "i2", line([0, 0, 1])), joint("j2", "i2", "i3", line([0, 0, 1]))];
  const plain = explode(at(), joints, 1);
  const dragged = explode(at([70, 0, 0]), joints, 1);

  it("takes what hangs on the part with it, bodies included, and nothing else", () => {
    for (const id of ["i2", "i3", "b1", "b2"]) expect(off(sub(get(dragged, id), get(plain, id)), [70, 0, 0])).toBeLessThanOrEqual(1e-9);
    for (const id of ["i1", "i4"]) expect(off(get(dragged, id), get(plain, id))).toBeLessThanOrEqual(0);
    expect(hangingOn(planExplosion(at(), joints), "i2")).toEqual(["i3"]);
    expect(hangingOn(planExplosion(at(), joints), "i4")).toEqual([]);
  });
  it("on a body moves that body alone", () => {
    const parts = at().map((p) => (p.id === "b1" ? { ...p, offset: [0, 25, 0] as Vec3 } : p));
    const r = explode(parts, joints, 0.5);
    const before = explode(at(), joints, 0.5);
    expect(off(sub(get(r, "b1"), get(before, "b1")), [0, 12.5, 0])).toBeLessThanOrEqual(1e-9);
    expect(off(get(r, "b2"), get(before, "b2"))).toBeLessThanOrEqual(0);
  });
});

describe("the guide lines", () => {
  const parts = [part("i1", [0, 0, 0], 100, { fixed: true }), part("i2", [0, 0, 150], 50), part("b1", [0, 0, 130], 10, { parent: "i2" }), part("b2", [0, 0, 170], 10, { parent: "i2" })];
  const plan = planExplosion(parts, [joint("j1", "i1", "i2", line([0, 0, 1], [30, 0, 100]), { point: [30, 0, 100] })]);
  it("run straight from where a thing belongs to where it is, a jointed part from its joint", () => {
    const moved = displacementsAt(plan, 1);
    const lines = new Map(guideLinesOf(plan, moved).map((l) => [l.id, l]));
    expect([...lines.keys()].sort()).toEqual(["b1", "b2", "i2"]);
    expect(off(lines.get("i2")!.from, [30, 0, 100])).toBeLessThanOrEqual(1e-9);
    expect(off(lines.get("i2")!.to, plus([30, 0, 100], get(moved, "i2")))).toBeLessThanOrEqual(1e-9);
    expect(off(lines.get("b1")!.from, plus([0, 0, 130], get(moved, "i2")))).toBeLessThanOrEqual(1e-9);
    expect(off(lines.get("b1")!.to, plus([0, 0, 130], get(moved, "b1")))).toBeLessThanOrEqual(1e-9);
  });
  it("are left out where the thing still covers the point it belongs at", () => {
    const [board, knob] = [part("b1", [0, 0, 0], [200, 9, 200], { fixed: true }), part("b2", [0, -12, 0], [10, 3, 10])];
    const near = [{ ...board, fixed: undefined }, { ...knob, fixed: true }] as ExplodePart[];
    // Each moves by 7.2 mm: worth a line for the knob, not for the board.
    expect(guideLinesOf(planExplosion([board, knob], []), displacementsAt(planExplosion([board, knob], []), 1)).map((l) => l.id)).toEqual(["b2"]);
    expect(guideLinesOf(planExplosion(near, []), displacementsAt(planExplosion(near, []), 1))).toEqual([]);
  });
  it("are none when nothing has moved", () => {
    expect(guideLinesOf(plan, displacementsAt(plan, 0))).toEqual([]);
  });
});

describe("speed", () => {
  it("300 bodies in 60 parts: the plan takes under 20 ms and a slider position under 2 ms, also on a busy computer", () => {
    const parts: ExplodePart[] = [part("i0", [0, 0, 0], 300, { fixed: true })];
    const joints: ExplodeJoint[] = [];
    for (let k = 1; k < 60; k++) {
      parts.push(part(`i${k}`, [(k % 7) * 40, (k % 5) * 30, k * 10], 20));
      if (k % 3 === 0) joints.push(joint(`j${k}`, `i${k - 1}`, `i${k}`, k % 2 ? line([0, 0, 1]) : null));
    }
    for (let k = 0; k < 300; k++) parts.push(part(`b${k}`, [(k % 11) * 9, (k % 13) * 8, k], 5, { parent: `i${k % 60}` }));
    const median = (runs: number, work: () => void): number => {
      const times = Array.from({ length: runs }, () => {
        const start = performance.now();
        work();
        return performance.now() - start;
      }).sort((a, b) => a - b);
      return times[Math.floor(runs / 2)]!;
    };
    const plan = planExplosion(parts, joints);
    const planning = median(100, () => void planExplosion(parts, joints));
    const moving = median(200, () => void displacementsAt(plan, 0.37));
    console.info(`explode: plan ${planning.toFixed(3)} ms, slider position ${moving.toFixed(3)} ms`);
    expect(planning).toBeLessThan(20);
    expect(moving).toBeLessThan(2);
  });
});
