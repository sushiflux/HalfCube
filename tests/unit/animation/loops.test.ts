// Joints that form a loop, computed in advance by the real engine: a four-bar linkage is where its geometry has it at every time, forwards and backwards, also
// past the point where it can go no further; and what is asked of the engine at all.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { frameAt, pictureOf, type Motion } from "../../../app/src/animation/index.ts";
import { computeLoop, LOOP_RATE, LoopCourse, loopTasksOf } from "../../../app/src/animation/loops.ts";
import { applyPlacement } from "../../../app/src/assembly/placement.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { fakeAssemblyLink } from "../assembly/joint-scene.ts";
import { BAR, barAngles, fourBar } from "../assembly/linkage.ts";
import { aboutZ, degreesAboutZ, motionIn, placeIn, sceneOf, xyz } from "./scene.ts";

const RAD = Math.PI / 180;
const START = 60;
const bars = sceneOf(fourBar(START * RAD));
const crank = (to: number, more: object = {}) => ({ kind: "joint" as const, joint: "j1", index: 0, unit: "deg" as const, to, ...more });
const rocker = (to: number, more: object = {}) => ({ ...crank(to), joint: "j4", ...more });
/** The same angle in the turn nearest to `near`, degrees. */
const wrap = (angle: number, near: number): number => angle - 360 * Math.round((angle - near) / 360);

const never = () => false;
type Link = Parameters<typeof computeLoop>[1];
async function computed(motion: Motion, link: Link): Promise<Map<string, LoopCourse>> {
  const out = new Map<string, LoopCourse>();
  for (const task of loopTasksOf(motion)) {
    const course = new LoopCourse(task);
    expect(await computeLoop(course, link, { stopped: never })).toBe(true);
    expect(course.done).toBe(true);
    // What it stands at when it begins to move, for every stretch that does not follow on another one, comes on top of what the engine was asked.
    const fresh = task.stretches.filter((s, i) => task.stretches[i - 1]?.to !== s.from).length;
    expect(course.count).toBe(task.samples + fresh);
    out.set(task.loop.space, course);
  }
  return out;
}

describe("what the engine is asked", () => {
  it("is nothing for an animation that leaves the loop alone", () => {
    expect(loopTasksOf(motionIn(bars, []))).toEqual([]);
    expect(loopTasksOf(motionIn(bars, [{ kind: "explode", to: 1 }]))).toEqual([]);
  });

  it("is the time in which a joint of the loop moves, 30 times a second and at every beginning and end", async () => {
    const motion = motionIn(bars, [crank(90), crank(60, { start: 5000, duration: 500 }), rocker(200, { start: 5250, duration: 1000 })]);
    const [task] = loopTasksOf(motion);
    expect(task!.stretches).toEqual([{ from: 0, to: 1000 }, { from: 5000, to: 5250 }, { from: 5250, to: 5500 }, { from: 5500, to: 6250 }]);
    expect(task!.samples).toBe(LOOP_RATE + 8 + 8 + 23);
    const { link, asked } = fakeAssemblyLink();
    await computeLoop(new LoopCourse(task!), link, { stopped: never });
    expect(asked).toHaveLength(task!.samples);
    expect(asked.every((c) => c.diagnose === false)).toBe(true);
    // Only the joints that have begun are led; the others follow the loop.
    expect(asked[0]!.joints.map((j) => j.drive?.length ?? 0)).toEqual([1, 0, 0, 0]);
  });

  it("ends when it is not wanted any more", async () => {
    const { link, asked } = fakeAssemblyLink();
    const [task] = loopTasksOf(motionIn(bars, [crank(90)]));
    const course = new LoopCourse(task!);
    expect(await computeLoop(course, link, { stopped: () => asked.length === 5 })).toBe(false);
    expect(asked).toHaveLength(5);
    expect(course.done).toBe(false);
  });

  it("changes only with what moves the loop", () => {
    const key = (moves: Parameters<typeof motionIn>[1]): string => loopTasksOf(motionIn(bars, moves))[0]!.key;
    expect(key([crank(90), { kind: "text", text: "a" }])).toBe(key([crank(90), { kind: "explode", to: 1 }]));
    expect(key([crank(90)])).not.toBe(key([crank(91)]));
  });
});

describeUnless(skipUnlessNativeRelease, "a four-bar linkage with the real engine", () => {
  let engine: TestEngine;
  let link: Link;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    link = realLink(engine);
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  it("is where its geometry has it, over a whole turn and more", async () => {
    const motion = motionIn(bars, [crank(START + 400, { duration: 4000 })]);
    const loops = await computed(motion, link);
    for (let t = 61; t <= 4000; t += 61) {
      const angle = START + t / 10;
      const picture = pictureOf(motion, frameAt(motion, t), loops);
      const { rocker: r } = barAngles(angle * RAD);
      expect(wrap(degreesAboutZ(placeIn(picture, "crank")), angle)).toBeCloseTo(angle, 1);
      const shown = degreesAboutZ(placeIn(picture, "rocker"));
      // Between two samples the way is straight, so it is off by a little.
      expect(Math.abs(wrap(shown, r / RAD) - r / RAD)).toBeLessThan(0.1);
      expect(picture.joints.get("j1")![0]).toBeCloseTo(angle, 6);
    }
  });

  it("stays together: the ends of the bars meet", async () => {
    const motion = motionIn(bars, [crank(200)]);
    const loops = await computed(motion, link);
    for (const t of [100, 333, 512, 777, 1000]) {
      const picture = pictureOf(motion, frameAt(motion, t), loops);
      const a = applyPlacement(placeIn(picture, "rocker")!, [BAR.rocker, 0, 0]);
      const b = applyPlacement(placeIn(picture, "coupler")!, [BAR.coupler, 0, 0]);
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.1);
    }
  });

  it("gives the same picture forwards and backwards", async () => {
    const motion = motionIn(bars, [crank(200), crank(80, { start: 1500 })]);
    const loops = await computed(motion, link);
    const times = Array.from({ length: 60 }, (_, i) => i * 45);
    const forwards = times.map((t) => pictureOf(motion, frameAt(motion, t), loops));
    const backwards = [...times].reverse().map((t) => pictureOf(motion, frameAt(motion, t), loops)).reverse();
    expect(backwards).toEqual(forwards);
    // And computed once more it is the same again.
    const again = await computed(motion, link);
    expect(times.map((t) => pictureOf(motion, frameAt(motion, t), again))).toEqual(forwards);
  });

  it("stops where it can go no further, says how far that is, and goes on from there", async () => {
    // Led at the rocker the linkage has a farthest position: crank and coupler in one line.
    const farthest = Math.acos((BAR.ground ** 2 + BAR.rocker ** 2 - (BAR.coupler - BAR.crank) ** 2) / (2 * BAR.ground * BAR.rocker)) / RAD;
    const nearest = Math.acos((BAR.ground ** 2 + BAR.rocker ** 2 - (BAR.coupler + BAR.crank) ** 2) / (2 * BAR.ground * BAR.rocker)) / RAD;
    const from = barAngles(START * RAD).rocker / RAD;
    // The rocker's own angle is measured from +X at its ground pin; the triangle's angle from the way back to the crank.
    const ends = [180 - farthest, 180 - nearest].flatMap((a) => [wrap(a, from), wrap(-a, from)]);
    const motion = motionIn(bars, [rocker(from - 170), rocker(from, { start: 1000 })]);
    const loops = await computed(motion, link);
    const marks = loops.get("root")!.marks.get("z1")!;
    expect(marks).toHaveLength(1);
    const reached = (marks[0] as { value: number }).value;
    expect(Math.min(...ends.map((e) => Math.abs(e - reached)))).toBeLessThan(0.5);
    const value = (t: number): number => pictureOf(motion, frameAt(motion, t), loops).joints.get("j4")![0]!;
    expect(value(990)).toBeCloseTo(reached, 1);
    expect(value(1000)).toBeCloseTo(reached, 6);
    // The next move starts there and gets to its end.
    expect(value(1500)).toBeCloseTo((reached + from) / 2, 1);
    expect(value(2000)).toBeCloseTo(from, 4);
    expect(loops.get("root")!.marks.has("z2")).toBe(false);
  });

  it("lets a second joint lead after the first, from where the loop has it", async () => {
    const motion = motionIn(bars, [crank(100), rocker(barAngles(70 * RAD).rocker / RAD, { start: 1000 })]);
    const loops = await computed(motion, link);
    const at = (t: number, joint: string): number => pictureOf(motion, frameAt(motion, t), loops).joints.get(joint)![0]!;
    expect(at(1000, "j4")).toBeCloseTo(barAngles(100 * RAD).rocker / RAD, 4);
    expect(at(2000, "j1")).toBeCloseTo(70, 3);
    expect(loops.get("root")!.marks.size).toBe(0);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("goes along as it is with a part of it that is moved freely", async () => {
    const parts = fourBar(START * RAD);
    const loose = sceneOf({ ...parts, parts: parts.parts.map((p) => ({ ...p, fixed: false })) });
    const motion = motionIn(loose, [crank(100), { kind: "place", part: "ground", offset: xyz(0, 0, 50), turn: aboutZ(0) }]);
    const loops = await computed(motion, link);
    const held = motionIn(bars, [crank(100)]);
    const heldLoops = await computed(held, link);
    const a = placeIn(pictureOf(motion, frameAt(motion, 700), loops), "rocker")!;
    const b = placeIn(pictureOf(held, frameAt(held, 700), heldLoops), "rocker")!;
    [b.move[0], b.move[1], 35].forEach((v, i) => expect(a.move[i]).toBeCloseTo(v, 6));
    expect(degreesAboutZ(a)).toBeCloseTo(degreesAboutZ(b), 6);
  });
});
