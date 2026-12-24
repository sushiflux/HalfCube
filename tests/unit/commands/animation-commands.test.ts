// The commands of the animations (commands/builtin-animation.ts): every edit is one undo step, a repeat changes nothing, a refusal says why and changes nothing,
// a template of several moves is one step, the camera of the first camera move is kept once, a move is only given a target of its own sort, and none of it asks
// the engine for anything.
import { describe, expect, it } from "vitest";
import { animationsOf } from "../../../app/src/document/animations.ts";
import type { Animation, AnimationMove, HalfCubeDocument, ViewPose } from "../../../app/src/document/types.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { DOCUMENT_FORMAT_ANIMATIONS, DOCUMENT_FORMAT_JOINTS } from "../../../app/src/engine/generated/protocol.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { modelKey } from "../../../app/src/model/model-sync.ts";
import { withAnimations } from "../../../app/src/document/animations.ts";
import { animationBase } from "../../fixtures/engine/animation-cases.ts";
import { fakeEngine, okResult, undoDepth } from "./helpers.ts";

const POSE: ViewPose = { target: { x: 0, y: 0, z: 0 }, eye: { x: 10, y: -10, z: 5 }, up: { x: 0, y: 0, z: 1 }, projection: "perspective", orthoHeight: 50 };
const OTHER: ViewPose = { ...POSE, eye: { x: -10, y: -10, z: 5 } };

/** A document with joints and occurrences and no animation, or the given one. */
function start(doc: HalfCubeDocument = withAnimations(animationBase(), [])) {
  const engine = fakeEngine();
  const model = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `S${i}`, extrude: (i) => `E${i}`, body: (i) => `B${i}` } });
  const { commands, document: store } = model;
  const run = async <R>(id: string, params: object): Promise<R> => {
    const result = okResult<R>(await commands.run(id, params));
    expect(documentProblems(store.getSnapshot())).toEqual([]);
    return result;
  };
  /** The edit has to be refused, with this code, and leave the document as it is. */
  const refuse = async (id: string, params: object, error: object): Promise<void> => {
    const before = store.getSnapshot();
    expect(await commands.run(id, params)).toMatchObject({ ok: false, error });
    expect(store.getSnapshot()).toBe(before);
  };
  const list = () => animationsOf(store.getSnapshot());
  return { model, commands, store, engine, run, refuse, list };
}
type Made = { animation: Animation; moves: AnimationMove[]; changed: boolean };
type Moved = { move: AnimationMove; changed: boolean };

const joint = (to: number, more: object = {}) => ({ kind: "joint", target: "j10", to, start: 0, duration: 1000, ...more });
const place = { kind: "place", target: "i1", offset: { x: 0, y: 0, z: 40 }, start: 0, duration: 1000 };

describe("animation.create", () => {
  it("makes an empty animation or one with its first moves, each as one undo step, and back to the older format on undo", async () => {
    const s = start();
    const base = undoDepth(s.store);
    expect(s.store.getSnapshot().format).toBe(DOCUMENT_FORMAT_JOINTS);
    const empty = await s.run<Made>("animation.create", {});
    expect(empty.animation).toMatchObject({ name: "Animation 1", moves: [] });
    expect(empty.animation.id).toMatch(/^z\d+$/);
    expect(s.store.getSnapshot().format).toBe(DOCUMENT_FORMAT_ANIMATIONS);
    const full = await s.run<Made>("animation.create", { name: "  Aufbau ", moves: [joint(90), { kind: "text", text: "Los", start: 0, duration: 500, even: false }] });
    expect(full.animation.name).toBe("Aufbau");
    expect(full.animation.moves).toMatchObject([{ kind: "joint", joint: "j10", index: 0, unit: "deg", to: 90 }, { kind: "text", text: "Los" }]);
    expect(full.animation.moves[1]).not.toHaveProperty("even");
    expect(undoDepth(s.store)).toBe(base + 2);
    s.store.undo();
    s.store.undo();
    expect(s.store.getSnapshot()).not.toHaveProperty("animations");
    expect(s.store.getSnapshot().format).toBe(DOCUMENT_FORMAT_JOINTS);
  });

  it("refuses a blank or too long name, a missing or foreign field, an unknown target and a time that is too late", async () => {
    const s = start();
    await s.refuse("animation.create", { name: "   " }, { code: "refused", details: { reason: "name" } });
    await s.refuse("animation.create", { name: "x".repeat(81) }, { code: "refused", details: { reason: "name" } });
    await s.refuse("animation.create", { moves: [{ kind: "joint", target: "j10", start: 0, duration: 1000 }] }, { code: "invalid_params" });
    await s.refuse("animation.create", { moves: [{ ...place, by: 3 }] }, { code: "invalid_params" });
    await s.refuse("animation.create", { moves: [joint(1, { target: "j99" })] }, { code: "not_found", details: { kind: "joint", id: "j99" } });
    await s.refuse("animation.create", { moves: [joint(1, { index: 1 })] }, { code: "refused", details: { reason: "no_value" } });
    await s.refuse("animation.create", { moves: [{ ...place, target: "h1" }] }, { code: "not_found", details: { kind: "part" } });
    await s.refuse("animation.create", { moves: [joint(1, { start: 599_500 })] }, { code: "refused", details: { reason: "invalid" } });
    await s.refuse("animation.create", { moves: [{ ...place, offset: { x: 600_000, y: 0, z: 0 } }] }, { code: "refused", details: { reason: "invalid" } });
    await s.refuse("animation.create", { moves: [{ ...place, turn: { x: 0, y: 0, z: 0, w: 0 } }] }, { code: "refused", details: { reason: "invalid" } });
    await s.refuse("animation.create", { moves: [{ kind: "explode", to: 2, start: 0, duration: 1000 }] }, { code: "refused", details: { reason: "invalid" } });
    expect(undoDepth(s.store)).toBe(0);
  });

  it("stores a turn with length 1 and the short way", async () => {
    const s = start();
    const { animation } = await s.run<Made>("animation.create", { moves: [{ ...place, turn: { x: 0, y: 0, z: -2, w: -2 } }] });
    const move = animation.moves[0]!;
    if (move.kind !== "place") throw new Error("kind");
    expect(move.turn.z).toBeCloseTo(Math.SQRT1_2, 12);
    expect(move.turn.w).toBeCloseTo(Math.SQRT1_2, 12);
    expect(Object.is(move.turn.x, 0)).toBe(true);
  });

  it("stops at the limits of animations and moves", async () => {
    const one: Animation = { id: "z1", name: "a", moves: [] };
    const full = start(withAnimations(animationBase(), Array.from({ length: 100 }, (_, i) => ({ ...one, id: `z5${i}x` }))));
    await full.refuse("animation.create", {}, { code: "refused", details: { reason: "too_many", refusal: { limit: 100 } } });
    await full.refuse("animation.duplicate", { id: "z50x" }, { code: "refused", details: { reason: "too_many" } });
    const move: AnimationMove = { id: "", kind: "text", text: "t", start: 0, duration: 100 };
    const many = start(withAnimations(animationBase(), [{ ...one, moves: Array.from({ length: 1000 }, (_, i) => ({ ...move, id: `z5${i}x` })) }]));
    await many.refuse("animation.addMoves", { id: "z1", moves: [joint(1)] }, { code: "refused", details: { reason: "too_many", refusal: { what: "moves", limit: 1000 } } });
    expect(many.list()[0]!.moves).toHaveLength(1000);
  });
});

describe("animation.rename, .duplicate and .delete", () => {
  it("rename is a step only when the name is another one", async () => {
    const s = start(animationBase());
    const base = undoDepth(s.store);
    expect(await s.run<Made>("animation.rename", { id: "z30", name: "Zerlegen" })).toMatchObject({ changed: true, animation: { name: "Zerlegen" } });
    expect(await s.run<Made>("animation.rename", { id: "z30", name: " Zerlegen " })).toMatchObject({ changed: false });
    expect(undoDepth(s.store)).toBe(base + 1);
    await s.refuse("animation.rename", { id: "z99", name: "X" }, { code: "not_found", details: { kind: "animation", id: "z99" } });
  });

  it("duplicate puts a copy with ids of its own behind the original, in one step", async () => {
    const s = start(animationBase());
    const base = undoDepth(s.store);
    const { animation } = await s.run<Made>("animation.duplicate", { id: "z30" });
    expect(s.list().map((a) => a.name)).toEqual(["Aufbau", "Aufbau 2", "Leer"]);
    const original = s.list()[0]!;
    const bare = (a: Animation) => a.moves.map(({ id: _id, ...rest }) => rest);
    expect(bare(animation)).toEqual(bare(original));
    expect(animation.startView).toEqual(original.startView);
    expect(new Set([...original.moves, ...animation.moves].map((m) => m.id)).size).toBe(14);
    expect(undoDepth(s.store)).toBe(base + 1);
  });

  it("delete removes it with its moves; undo brings it back", async () => {
    const s = start(animationBase());
    await s.run("animation.delete", { id: "z30" });
    expect(s.list().map((a) => a.id)).toEqual(["z40"]);
    s.store.undo();
    expect(s.list()).toEqual(animationsOf(animationBase()));
  });
});

describe("the moves", () => {
  it("several are added in one step, at the end of the list in the order given", async () => {
    const s = start(animationBase());
    const base = undoDepth(s.store);
    const { moves, animation } = await s.run<Made>("animation.addMoves", { id: "z40", moves: [joint(90, { start: 5000 }), joint(0, { start: 0 }), place] });
    expect(moves.map((m) => m.start)).toEqual([5000, 0, 0]);
    expect(animation.moves).toEqual(moves);
    expect(undoDepth(s.store)).toBe(base + 1);
  });

  it("a change names only what is different; the same again is no step, and a field of another kind is an invalid parameter", async () => {
    const s = start(animationBase());
    const base = undoDepth(s.store);
    expect(await s.run<Moved>("animation.changeMove", { move: "z31", start: 300, to: 45, even: true })).toMatchObject({ changed: true, move: { start: 300, duration: 2000, to: 45, even: true } });
    expect((await s.run<Moved>("animation.changeMove", { move: "z31", even: false })).move).not.toHaveProperty("even");
    expect(await s.run<Moved>("animation.changeMove", { move: "z31", start: 300, even: false })).toMatchObject({ changed: false });
    expect((await s.run<Moved>("animation.changeMove", { move: "z33", from: null })).move).not.toHaveProperty("from");
    expect(undoDepth(s.store)).toBe(base + 3);
    await s.refuse("animation.changeMove", { move: "z31", text: "x" }, { code: "invalid_params" });
    await s.refuse("animation.changeMove", { move: "z33", to: 1.5 }, { code: "refused", details: { reason: "invalid" } });
    await s.refuse("animation.changeMove", { move: "z30", start: 0 }, { code: "not_found", details: { kind: "move" } });
  });

  it("a lost move can still be changed and deleted", async () => {
    const doc = animationBase();
    const s = start({ ...doc, views: [] });
    expect(await s.run<Moved>("animation.changeMove", { move: "z35", start: 200 })).toMatchObject({ changed: true });
    await s.run("animation.deleteMove", { move: "z35" });
    expect(s.list()[0]!.moves).toHaveLength(6);
  });

  it("another target has to be of the same sort: an angle for an angle, a distance for a distance", async () => {
    const s = start(animationBase());
    const to = (move: string, target: string, index?: number) => s.run<Moved>("animation.retargetMove", { move, target, ...(index === undefined ? {} : { index }) });
    // The first angle of a planar joint is its third value.
    expect(await to("z31", "j14")).toMatchObject({ changed: true, move: { joint: "j14", index: 2, unit: "deg", to: 90 } });
    expect(await to("z31", "j13", 1)).toMatchObject({ move: { joint: "j13", index: 1 } });
    await s.refuse("animation.retargetMove", { move: "z31", target: "j11" }, { code: "refused", details: { reason: "other_unit" } });
    await s.refuse("animation.retargetMove", { move: "z31", target: "j14", index: 0 }, { code: "refused", details: { reason: "other_unit" } });
    await s.refuse("animation.retargetMove", { move: "z31", target: "j10", index: 2 }, { code: "refused", details: { reason: "no_value" } });
    await s.refuse("animation.retargetMove", { move: "z31", target: "i1" }, { code: "not_found", details: { kind: "joint" } });
    expect(await to("z32", "b5")).toMatchObject({ move: { part: "b5" } });
    expect(await to("z34", "i4")).toMatchObject({ move: { target: "i4" } });
    expect(await to("z35", "v20")).toMatchObject({ changed: false });
    await s.refuse("animation.retargetMove", { move: "z36", target: "v20" }, { code: "refused", details: { reason: "no_target" } });
    await s.refuse("animation.retargetMove", { move: "z32", target: "b5", index: 0 }, { code: "invalid_params" });
  });
});

describe("the camera at the beginning", () => {
  it("is kept with the first camera move, stays with the later ones and goes with the last", async () => {
    const s = start();
    const camera = { pose: POSE };
    s.commands.workspace.provideCamera({ getPose: () => camera.pose, setPose: () => undefined });
    const { animation } = await s.run<Made>("animation.create", { moves: [joint(90)] });
    expect(animation).not.toHaveProperty("startView");
    const table = { kind: "turntable", by: 360, start: 0, duration: 1000 };
    const first = await s.run<Made>("animation.addMoves", { id: animation.id, moves: [table] });
    expect(first.animation.startView).toEqual(POSE);
    camera.pose = OTHER;
    const second = await s.run<Made>("animation.addMoves", { id: animation.id, moves: [{ kind: "view", target: "v20", start: 0, duration: 1000 }] });
    expect(second.animation.startView).toEqual(POSE);
    expect(await s.run<Made>("animation.setStartView", { id: animation.id })).toMatchObject({ changed: true, animation: { startView: OTHER } });
    expect(await s.run<Made>("animation.setStartView", { id: animation.id })).toMatchObject({ changed: false });
    await s.run("animation.deleteMove", { move: first.moves[0]!.id });
    expect(s.list()[0]).toHaveProperty("startView");
    await s.run("animation.deleteMove", { move: second.moves[0]!.id });
    expect(s.list()[0]).not.toHaveProperty("startView");
    await s.refuse("animation.setStartView", { id: animation.id }, { code: "refused", details: { reason: "no_camera_move" } });
  });

  it("can be given, and is left out where there is no view to take it from", async () => {
    const s = start();
    const table = { kind: "turntable", by: 360, start: 0, duration: 1000 };
    expect((await s.run<Made>("animation.create", { moves: [table], startView: POSE })).animation.startView).toEqual(POSE);
    const without = await s.run<Made>("animation.create", { moves: [table] });
    expect(without.animation).not.toHaveProperty("startView");
    await s.refuse("animation.setStartView", { id: without.animation.id }, { code: "unavailable", details: { reason: "needs_camera" } });
  });
});

it("no edit of an animation is another input of the model: the same checksum, and nothing is sent", async () => {
  const s = start();
  await new Promise((r) => setTimeout(r, 0));
  const key = modelKey(s.store.getSnapshot());
  const sent = s.engine.sent.length;
  const { animation } = await s.run<Made>("animation.create", { moves: [joint(90), place] });
  await s.run("animation.changeMove", { move: animation.moves[0]!.id, to: 10 });
  await s.run("animation.delete", { id: animation.id });
  await new Promise((r) => setTimeout(r, 20));
  expect(modelKey(s.store.getSnapshot())).toBe(key);
  expect(s.engine.sent.length).toBe(sent);
});

it("answers busy while a gesture of the window has an undo group open", async () => {
  const s = start();
  const group = s.store.beginGroup();
  await s.refuse("animation.create", {}, { code: "busy" });
  group.close();
  expect(s.list()).toEqual([]);
});
