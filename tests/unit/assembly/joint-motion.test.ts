// Moving joints: the limits a value is cut to, the rest position, two joints linked in a ratio, a suppressed joint that holds nothing, the eye of a
// joint, the numbers written without rounding noise, and the motion check that runs a joint from limit to limit (assembly/joint-drive.ts, model/joint-edit.ts,
// model/motion-check.ts). The cabinet of joint-scene.ts: door i1 on hinge j30, drawer i5 on slide j32.
import { describe, expect, it } from "vitest";
import { applyJoints } from "../../../app/src/assembly/apply-joints.ts";
import { viewJointFrames } from "../../../app/src/assembly/joint-frames.ts";
import { atRest, clampToLimits, drivenValues, reachableRange, restValuesOf, shownRange, storedLimits, tidyValue } from "../../../app/src/assembly/joint-drive.ts";
import type { Placement } from "../../../app/src/assembly/placement.ts";
import { jointsOf } from "../../../app/src/document/joints.ts";
import { placementOf } from "../../../app/src/document/occurrences.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { HalfCubeDocument, Joint } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { linkJoint, moveJoint, previewValues, restJoints, setJointLimits, setJointsSuppressed, setJointsVisible, type JointSolver } from "../../../app/src/model/joint-edit.ts";
import { checkMotion, motionSamples, stepCount } from "../../../app/src/model/motion-check.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { jointSigns } from "../../../app/src/screens/main/joint-signs.ts";
import { aboutZ, cabinet, cabinetView, HINGE_1, silentLink, SLIDE_L } from "./joint-scene.ts";

const close = (a: readonly number[], b: readonly number[], digits = 9) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const placeOf = (doc: HalfCubeDocument, id: string): Placement => placementOf(doc.occurrences!.find((o) => o.id === id)!);
const jointOf = (doc: HalfCubeDocument, id: string): Joint => jointsOf(doc).find((j) => j.id === id)!;
const solver: JointSolver = { view: cabinetView(), link: silentLink };

/** A door that opens from 0 to 110 degrees and rests at 0; a drawer that comes out from 0 to 300 mm. */
const DOOR: Joint = { ...HINGE_1, values: [0], limits: [{ min: 0, max: 110 }] };
const DRAWER: Joint = { ...SLIDE_L, values: [0], limits: [{ min: 0, max: 300 }] };

describe("limits", () => {
  it("cut a value to the nearest limit; an open end lets it go", () => {
    expect(clampToLimits(DOOR, [130])).toEqual([110]);
    expect(clampToLimits(DOOR, [-5])).toEqual([0]);
    expect(clampToLimits({ limits: [{ max: 10 }] }, [-1e6])).toEqual([-1e6]);
    expect(clampToLimits({}, [12345])).toEqual([12345]);
  });

  it("moving past a limit stops the part there: one undo step, the value at the limit", async () => {
    const store = new DocumentStore(cabinet([DOOR, DRAWER]));
    const done = await moveJoint(store, "j30", [150], solver);
    expect(done).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30").values).toEqual([110]);
    close(placeOf(store.getSnapshot(), "i1").turn, aboutZ(110));
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(store.undo()).toBe(true);
    expect(jointOf(store.getSnapshot(), "j30").values).toEqual([0]);
    expect(store.undo()).toBe(false);
  });

  it("a value that does not change makes no undo step", async () => {
    const store = new DocumentStore(cabinet([DOOR]));
    expect(await moveJoint(store, "j30", [-20], solver)).toMatchObject({ ok: true, changed: false });
    expect(store.undo()).toBe(false);
  });

  it("new limits move a value outside them to the nearest one, in the same undo step; null removes them", async () => {
    const store = new DocumentStore(cabinet([{ ...DOOR, values: [100] }]));
    expect(await setJointLimits(store, "j30", [{ min: 0, max: 90 }], solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30")).toMatchObject({ values: [90], limits: [{ min: 0, max: 90 }] });
    expect(await setJointLimits(store, "j30", [null], solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30")).not.toHaveProperty("limits");
    expect(store.undo()).toBe(true);
    expect(store.undo()).toBe(true);
    expect(jointOf(store.getSnapshot(), "j30")).toMatchObject({ values: [100], limits: [{ min: 0, max: 110 }] });
  });

  it("a ball has no limits, and a lower limit above the upper one is refused", async () => {
    const store = new DocumentStore(cabinet([DOOR]));
    expect(await setJointLimits(store, "j30", [{ min: 50, max: 10 }], solver)).toMatchObject({ ok: false, refusal: { reason: "invalid" } });
    expect(storedLimits("ball", [{ min: 1 }, null, null])).toBeUndefined();
    expect(storedLimits("revolute", [{}])).toBeUndefined();
    expect(storedLimits("revolute", [{ min: 0, rest: 0 }])).toEqual([{ min: 0 }]);
  });

  it("the stretch shown: the limits, else half a turn each way, or the size of the part each way", () => {
    expect(shownRange(DOOR, 0, 500)).toEqual({ min: 0, max: 110 });
    expect(shownRange({ kind: "revolute", values: [0] }, 0, 500)).toEqual({ min: -180, max: 180 });
    expect(shownRange({ kind: "slider", values: [20] }, 0, 400)).toEqual({ min: -400, max: 420 });
  });
});

describe("the rest position", () => {
  it("is the stored rest of each value, else 0, cut to the limits", () => {
    expect(restValuesOf(DOOR)).toEqual([0]);
    expect(restValuesOf({ kind: "revolute", limits: [{ min: 10, max: 90 }] })).toEqual([10]);
    expect(restValuesOf({ kind: "cylindrical", limits: [{}, { rest: 15 }] })).toEqual([0, 15]);
    expect(atRest({ ...DOOR, values: [0] })).toBe(true);
    expect(atRest({ ...DOOR, values: [1e-13] })).toBe(true);
    expect(atRest({ ...DOOR, values: [75] })).toBe(false);
  });

  it("\"Ruhelage\" puts the parts back in one undo step; at rest it changes nothing", async () => {
    const store = new DocumentStore(cabinet([{ ...DOOR, values: [75] }, { ...DRAWER, values: [120] }]));
    expect(await restJoints(store, ["j30", "j32"], solver)).toMatchObject({ ok: true, changed: true });
    const doc = store.getSnapshot();
    expect(jointOf(doc, "j30").values).toEqual([0]);
    expect(jointOf(doc, "j32").values).toEqual([0]);
    close(placeOf(doc, "i1").turn, aboutZ(0));
    close(placeOf(doc, "i5").move, [0, 0, 0]);
    expect(await restJoints(store, ["j30"], solver)).toMatchObject({ ok: true, changed: false });
    expect(store.undo()).toBe(true);
    expect(jointOf(store.getSnapshot(), "j30").values).toEqual([75]);
  });
});

describe("two joints linked in a ratio", () => {
  // The drawer follows the door: 2 mm per degree.
  const linked = (): HalfCubeDocument => cabinet([DOOR, { ...DRAWER, link: { joint: "j30", ratio: 2 } }]);

  it("moving either one moves the other; the group stops where the first member meets a limit", () => {
    const doc = linked();
    expect(drivenValues(doc, jointOf(doc, "j30"), [40])).toEqual(new Map([["j30", [40]], ["j32", [80]]]));
    expect(drivenValues(doc, jointOf(doc, "j32"), [100])).toEqual(new Map([["j30", [50]], ["j32", [100]]]));
    // The door may open to 110, but the drawer only to 300 mm = 150 degrees: the door's limit wins; then the drawer's 300 is not reached.
    expect(reachableRange(doc, jointOf(doc, "j32"), 0)).toEqual({ min: 0, max: 220 });
    expect(drivenValues(doc, jointOf(doc, "j32"), [999])).toEqual(new Map([["j30", [110]], ["j32", [220]]]));
  });

  it("linking sets the follower at once, and the link is kept, saved and removed as undo steps", async () => {
    const store = new DocumentStore(cabinet([{ ...DOOR, values: [30] }, DRAWER]));
    expect(await linkJoint(store, "j32", { joint: "j30", ratio: 2 }, solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j32")).toMatchObject({ values: [60], link: { joint: "j30", ratio: 2 } });
    close(placeOf(store.getSnapshot(), "i5").move, [60, 0, 0]);
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    expect(await moveJoint(store, "j30", [45], solver)).toMatchObject({ ok: true });
    expect(jointOf(store.getSnapshot(), "j32").values).toEqual([90]);
    expect(await linkJoint(store, "j32", null, solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j32")).not.toHaveProperty("link");
    expect(await moveJoint(store, "j30", [10], solver)).toMatchObject({ ok: true });
    expect(jointOf(store.getSnapshot(), "j32").values).toEqual([90]);
  });

  it("a link to itself, to an unknown joint or with the ratio 0 is refused", async () => {
    const store = new DocumentStore(cabinet([DOOR, DRAWER]));
    expect(await linkJoint(store, "j32", { joint: "j32", ratio: 1 }, solver)).toMatchObject({ ok: false, refusal: { reason: "invalid" } });
    expect(await linkJoint(store, "j32", { joint: "j99", ratio: 1 }, solver)).toMatchObject({ ok: false, refusal: { reason: "invalid" } });
    expect(await linkJoint(store, "j32", { joint: "j30", ratio: 0 }, solver)).toMatchObject({ ok: false, refusal: { reason: "invalid" } });
    expect(store.undo()).toBe(false);
  });
});

describe("a suppressed joint", () => {
  it("holds nothing: its parts stay where they are stored and it is no trouble", async () => {
    const doc = cabinet([{ ...DOOR, values: [60], suppressed: true }]);
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    const answer = await applyJoints(doc, frames, silentLink);
    expect(answer.joints.get("j30")).toEqual({ state: "suppressed" });
    expect(answer.placements.has("i1")).toBe(false);
  });

  it("switching it off leaves the door where it is; switching it on puts the door where its value says, each one undo step", async () => {
    const store = new DocumentStore(cabinet([{ ...DOOR, values: [60] }]));
    await moveJoint(store, "j30", [60], solver);
    const before = placeOf(store.getSnapshot(), "i1");
    expect(await setJointsSuppressed(store, ["j30"], true, solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30").suppressed).toBe(true);
    expect(placeOf(store.getSnapshot(), "i1")).toEqual(before);
    // Moved by hand while it holds nothing, then switched on: it goes back to 60 degrees.
    const moved = store.getSnapshot();
    store.commit({ ...moved, occurrences: moved.occurrences!.map((o) => (o.id === "i1" ? { ...o, place: { move: { x: 5, y: 0, z: 0 }, turn: { x: 0, y: 0, z: 0, w: 1 } } } : o)) });
    expect(await setJointsSuppressed(store, ["j30"], false, solver)).toMatchObject({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30")).not.toHaveProperty("suppressed");
    close(placeOf(store.getSnapshot(), "i1").turn, aboutZ(60));
    expect(await setJointsSuppressed(store, ["j30"], false, solver)).toMatchObject({ ok: true, changed: false });
  });
});

describe("the eye of a joint", () => {
  it("hides only its sign, as one undo step", async () => {
    const store = new DocumentStore(cabinet([DOOR, DRAWER]));
    const doc = store.getSnapshot();
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    expect(jointSigns(doc, frames, new Map(), "").map((s) => s.id)).toEqual(["j30", "j32"]);
    expect(setJointsVisible(store, ["j30"], false)).toEqual({ ok: true, changed: true });
    expect(jointOf(store.getSnapshot(), "j30").hidden).toBe(true);
    expect(jointSigns(store.getSnapshot(), frames, new Map(), "").map((s) => s.id)).toEqual(["j32"]);
    expect(store.getSnapshot().occurrences).toBe(doc.occurrences);
    expect(setJointsVisible(store, ["j30"], false)).toEqual({ ok: true, changed: false });
    expect(store.undo()).toBe(true);
    expect(jointOf(store.getSnapshot(), "j30")).not.toHaveProperty("hidden");
  });
});

describe("no rounding noise", () => {
  it("values are written with twelve digits and without noise around 0", () => {
    expect(tidyValue(0.1 + 0.2, "length")).toBe(0.3);
    expect(tidyValue(1e-13, "angle")).toBe(0);
    expect(tidyValue(-1e-14, "length")).toBe(0);
    expect(Object.is(tidyValue(-1e-14, "length"), -0)).toBe(false);
    expect(tidyValue(89.99999999999997, "angle")).toBe(90);
  });

  it("a slider value with noise and a ratio of a third are written tidy", async () => {
    const store = new DocumentStore(cabinet([{ ...DOOR, values: [30] }, { ...DRAWER, values: [10] }]));
    await moveJoint(store, "j30", [33.300000000000004], solver);
    expect(jointOf(store.getSnapshot(), "j30").values).toEqual([33.3]);
    await linkJoint(store, "j32", { joint: "j30", ratio: 1 / 3 }, solver);
    const drawer = jointOf(store.getSnapshot(), "j32");
    expect(String(drawer.values[0]).length).toBeLessThanOrEqual(14);
    expect(String(drawer.link!.ratio).length).toBeLessThanOrEqual(14);
  });
});

describe("the preview of a slider", () => {
  it("moves the parts in a copy of the document; the document itself does not change", async () => {
    const doc = cabinet([DOOR]);
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    const { doc: moved, values } = await previewValues(doc, frames, new Map([["j30", [500]]]), silentLink);
    expect(values.get("j30")).toEqual([110]);
    close(placeOf(moved, "i1").turn, aboutZ(110));
    expect(jointOf(doc, "j30").values).toEqual([0]);
  });
});

describe("checking a motion", () => {
  it("cuts each stretch into steps: every 2 degrees of a turn, 60 along a way, 8 to 120", () => {
    expect(stepCount("angle", { min: 0, max: 110 })).toBe(55);
    expect(stepCount("angle", { min: 0, max: 4 })).toBe(8);
    expect(stepCount("angle", { min: -180, max: 180 })).toBe(120);
    expect(stepCount("length", { min: 0, max: 300 })).toBe(60);
    expect(stepCount("length", { min: 5, max: 5 })).toBe(0);
    const samples = motionSamples([10, 20], ["length", "angle"], [{ min: 0, max: 10 }, { min: 0, max: 0 }]);
    expect(samples).toHaveLength(61);
    expect(samples[0]!.values).toEqual([0, 20]);
    expect(samples.at(-1)!.values).toEqual([10, 20]);
  });

  /** An engine that finds the door and the cabinet overlapping beyond 90 degrees, and the drawer in the cabinet at every step. */
  function overlapEngine() {
    let call = 0;
    const doors: number[] = [];
    const link: Pick<EngineLink, "request"> = {
      request: ((command: { type: string; bodies?: string[]; at?: { turn: { z: number; w: number } }[] }) => {
        if (command.type !== "inspect.interference") return silentLink.request(command as never);
        call++;
        const bodies = command.bodies!;
        const door = bodies.indexOf("b1");
        // The turn of the door's place: the angle about Z.
        const q = command.at?.[door]?.turn ?? { z: 0, w: 1 };
        const angle = (2 * Math.atan2(q.z, q.w) * 180) / Math.PI;
        doors.push(angle);
        const box = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: 1, z: 1 } };
        // The drawer sits in the cabinet all along: the two never move against each other, so this joint has nothing to do with it.
        const still = { a: "b4", b: "b5", aEntry: bodies.indexOf("b4"), bEntry: bodies.indexOf("b5"), volume: 3, bbox: box, mesh: {} };
        const pairs = angle > 90.5 ? [{ a: "b1", b: "b5", aEntry: door, bEntry: bodies.indexOf("b5"), volume: 12, bbox: box, mesh: {} }, still] : [still];
        return { reply: Promise.resolve({ message: { type: "interferenceResult", replyTo: call, revision: 1, bodies: [], candidates: 1, pairs, touching: [], failed: [], timeMs: 1 } }), cancel: () => {} } as never;
      }) as EngineLink["request"],
    };
    return { link, doors };
  }

  it("runs the door from limit to limit and reports where it overlaps the cabinet, not the drawer that never moves; the document never changes", async () => {
    const doc = cabinet([DOOR]);
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    const { link, doors } = overlapEngine();
    const seen: number[] = [];
    const result = await checkMotion({ doc, frames, joint: "j30", ranges: [{ min: 0, max: 110 }], link, solid: () => true, onStep: (s) => seen.push(s.values[0]!) });
    expect(result.stopped).toBe(false);
    expect(result.steps).toBe(56);
    expect(seen[0]).toBe(0);
    expect(seen.at(-1)).toBe(110);
    expect(doors.length).toBe(56);
    expect(result.overlaps).toHaveLength(1);
    expect(result.overlaps[0]).toMatchObject({ a: { body: "b1" }, b: { body: "b5" }, value: 0, to: 110, volume: 12 });
    expect(result.overlaps[0]!.from).toBeGreaterThan(90);
    expect(result.overlaps[0]!.from).toBeLessThan(93);
    expect(jointOf(doc, "j30").values).toEqual([0]);
  });

  it("can be cancelled between two steps", async () => {
    const doc = cabinet([DOOR]);
    const frames = viewJointFrames({ doc, view: cabinetView() }, jointsOf(doc));
    const { link } = overlapEngine();
    let steps = 0;
    const result = await checkMotion({ doc, frames, joint: "j30", ranges: [{ min: 0, max: 110 }], link, solid: () => true, onStep: () => steps++, stopped: () => steps >= 5 });
    expect(result.stopped).toBe(true);
    expect(steps).toBe(5);
    expect(result.overlaps).toEqual([]);
  });
});
