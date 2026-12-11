// The running measure tool (steps/measure/session.ts): the first and second pick, the third click that starts anew, the right-click, what is shown while
// the engine measures and while the model is rebuilt, an answer that belongs to another state of a body never shown, a pick that is gone dropped, and the
// engine's failure. The engine is a function the tests answer by hand.
import { describe, expect, it } from "vitest";
import type { MeasureRef, MeasureResult, MeasuredItem } from "../../../app/src/engine/generated/protocol.ts";
import type { MeasureWorld } from "../../../app/src/steps/measure/pick.ts";
import { MeasureSession, type ModelFacts } from "../../../app/src/steps/measure/session.ts";
import type { EntityRef } from "../../../app/src/viewport/types.ts";

const body = (id: string, meshKey: string, faces = 2) => ({
  id,
  meshKey,
  preview: false,
  faces: Array.from({ length: faces }, (_, i) => ({ name: `${id}:f${i}`, surface: "plane" as const, triangleStart: 0, triangleCount: 0 })),
  edges: [],
});
const worldOf = (...bodies: ReturnType<typeof body>[]): MeasureWorld => ({ bodies, steps: [], sketches: [] });
const facts = (world: MeasureWorld, over: Partial<ModelFacts> = {}): ModelFacts => ({ world, unsettled: false, engineReady: true, ...over });

const face = (bodyId: string, faceId: number): EntityRef => ({ kind: "face", bodyId, faceId });
const item = (meshKey: string | undefined, over: Partial<MeasuredItem> = {}): MeasuredItem => ({ kind: "face", ...(meshKey ? { meshKey } : {}), area: 100, ...over });
const result = (a: MeasuredItem, b?: MeasuredItem, over: Partial<MeasureResult> = {}): MeasureResult => ({ type: "measureResult", replyTo: 1, revision: 1, a, ...(b ? { b, pair: { distance: 5 } } : {}), timeMs: 1, ...over });

/** An engine the test answers by hand: every question waits until it is answered or refused. */
function engine() {
  const asked: { a: MeasureRef; b: MeasureRef | undefined; answer: (r: MeasureResult) => void; refuse: (e: unknown) => void }[] = [];
  const ask = (a: MeasureRef, b: MeasureRef | undefined) =>
    new Promise<MeasureResult>((resolve, reject) => {
      asked.push({ a, b, answer: resolve, refuse: reject });
    });
  return { asked, ask };
}
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function started(world = worldOf(body("b1", "k1"), body("b2", "k2"))) {
  const e = engine();
  const session = new MeasureSession(e.ask);
  session.begin(facts(world));
  return { e, session, world };
}

describe("the picks", () => {
  it("starts with nothing picked and asks nothing", () => {
    const { e, session } = started();
    expect(session.getState()).toMatchObject({ active: true, phase: "first", subjects: [], result: { kind: "none" }, notice: null });
    expect(e.asked).toHaveLength(0);
    expect(session.hasPicks).toBe(false);
  });

  it("measures the first pick on its own at once, and shows no number until the engine has answered", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    expect(session.getState()).toMatchObject({ phase: "second", result: { kind: "waiting" } });
    expect(e.asked).toHaveLength(1);
    expect(e.asked[0]!.b).toBeUndefined();
    expect(e.asked[0]!.a).toEqual({ kind: "bodyFace", face: { body: "b1", face: "b1:f0" } });
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    expect(session.getState().result).toMatchObject({ kind: "ready", answer: { a: { area: 100 } } });
  });

  it("measures the second pick with the first, and a third click starts a new measurement with that thing", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    session.click(face("b2", 1), false);
    expect(session.getState()).toMatchObject({ phase: "done", result: { kind: "waiting" } });
    expect(e.asked[1]!.b).toEqual({ kind: "bodyFace", face: { body: "b2", face: "b2:f1" } });
    e.asked[1]!.answer(result(item("k1"), item("k2")));
    await settle();
    expect(session.getState().result.kind).toBe("ready");
    expect(session.getState().subjects).toHaveLength(2);
    session.click(face("b1", 1), false);
    expect(session.getState().subjects).toHaveLength(1);
    expect(session.getState().phase).toBe("second");
    expect(e.asked[2]!.b).toBeUndefined();
  });

  it("takes the whole body for a click with Shift", () => {
    const { e, session } = started();
    session.click(face("b1", 0), true);
    expect(e.asked[0]!.a).toEqual({ kind: "body", body: "b1" });
  });

  it("ignores a click on nothing, and a thing it cannot measure only says so", () => {
    const { e, session } = started();
    session.click(null, false);
    expect(session.getState().phase).toBe("first");
    session.click({ kind: "component", componentId: "root" }, false);
    expect(session.getState()).toMatchObject({ phase: "first", notice: { kind: "notMeasurable" } });
    expect(e.asked).toHaveLength(0);
    // The remark goes with the next good pick.
    session.click(face("b1", 0), false);
    expect(session.getState().notice).toBeNull();
  });

  it("clears the picks with a right-click, and does nothing when none is picked", async () => {
    const { e, session } = started();
    expect(session.clear()).toBe(false);
    session.click(face("b1", 0), false);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    expect(session.clear()).toBe(true);
    expect(session.getState()).toMatchObject({ phase: "first", subjects: [], result: { kind: "none" } });
    expect(session.hasPicks).toBe(false);
    // The answer that arrives late for what was cleared shows nothing.
    session.click(face("b2", 0), false);
    expect(session.getState().result.kind).toBe("waiting");
  });

  it("forgets everything when it ends, and an answer that arrives later changes nothing", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    session.end();
    expect(session.getState().active).toBe(false);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    expect(session.getState()).toMatchObject({ active: false, subjects: [], result: { kind: "none" } });
  });
});

describe("a number that belongs to another state of the model is never shown", () => {
  it("does not show an answer for what was picked before the model changed, and asks for the new state", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    // The body is rebuilt while the engine still measures the old one.
    session.update(facts(worldOf(body("b1", "k1-new"), body("b2", "k2"))));
    expect(e.asked).toHaveLength(2);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    expect(session.getState().result.kind).toBe("waiting");
    e.asked[1]!.answer(result(item("k1-new", { area: 250 })));
    await settle();
    expect(session.getState().result).toMatchObject({ kind: "ready", answer: { a: { area: 250 } } });
  });

  it("shows no number while the model is being rebuilt, and shows the answer again when nothing it read has changed", async () => {
    const { e, session, world } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    session.update(facts(world, { unsettled: true }));
    expect(session.getState().result.kind).toBe("waiting");
    session.update(facts(world));
    expect(session.getState().result.kind).toBe("ready");
    expect(e.asked).toHaveLength(1);
  });

  it("asks again after a rebuild that changed the body, and not before it is done", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.answer(result(item("k1")));
    await settle();
    session.update(facts(worldOf(body("b1", "k1-new"), body("b2", "k2")), { unsettled: true }));
    expect(e.asked).toHaveLength(1);
    expect(session.getState().result.kind).toBe("waiting");
    session.update(facts(worldOf(body("b1", "k1-new"), body("b2", "k2"))));
    expect(e.asked).toHaveLength(2);
    e.asked[1]!.answer(result(item("k1-new", { area: 7 })));
    await settle();
    expect(session.getState().result).toMatchObject({ kind: "ready", answer: { a: { area: 7 } } });
  });

  it("asks once more when the answer names another mesh key than the window shows, and then waits for the next change", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.answer(result(item("someone-else")));
    await settle();
    expect(e.asked).toHaveLength(2);
    expect(session.getState().result.kind).toBe("waiting");
    e.asked[1]!.answer(result(item("someone-else")));
    await settle();
    expect(e.asked).toHaveLength(2);
    expect(session.getState().result.kind).toBe("waiting");
    // The next change of the model asks anew and a matching answer is shown.
    session.update(facts(worldOf(body("b1", "k1-next"), body("b2", "k2"))));
    expect(e.asked).toHaveLength(3);
    e.asked[2]!.answer(result(item("k1-next")));
    await settle();
    expect(session.getState().result.kind).toBe("ready");
  });

  it("does not ask while the engine is not ready, and asks when it is", () => {
    const e = engine();
    const session = new MeasureSession(e.ask);
    const world = worldOf(body("b1", "k1"));
    session.begin(facts(world, { engineReady: false }));
    session.click(face("b1", 0), false);
    expect(e.asked).toHaveLength(0);
    expect(session.getState().result.kind).toBe("waiting");
    session.update(facts(world));
    expect(e.asked).toHaveLength(1);
  });
});

describe("a command that previews a step while something is measured", () => {
  // While a command previews, the body it changes is a preview body: the committed one is not there.
  const during = (): ModelFacts => facts(worldOf(body("b2", "k2")), { unsettled: true });

  it("leaves the picks alone: the number waits, and follows when the step is done", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    session.click(face("b2", 0), false);
    e.asked.at(-1)!.answer(result(item("k1"), item("k2")));
    await settle();
    session.update(during());
    expect(session.getState()).toMatchObject({ phase: "done", result: { kind: "waiting" }, notice: null });
    expect(session.getState().subjects).toHaveLength(2);
    session.update(facts(worldOf(body("b1", "k1-new"), body("b2", "k2"))));
    expect(session.getState()).toMatchObject({ phase: "done", notice: null });
    e.asked.at(-1)!.answer(result(item("k1-new"), item("k2"), { pair: { distance: 30 } }));
    await settle();
    expect(session.getState().result).toMatchObject({ kind: "ready", answer: { pair: { distance: 30 } } });
  });

  it("drops a pick when the body is really gone afterwards", () => {
    const { session } = started();
    session.click(face("b1", 0), false);
    session.update(during());
    expect(session.hasPicks).toBe(true);
    session.update(facts(worldOf(body("b2", "k2"))));
    expect(session.getState()).toMatchObject({ phase: "first", subjects: [], notice: { kind: "dropped" } });
  });

  it("keeps the face by its name when its number in the body changes, and never measures another one in its place", () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    const turned = body("b1", "k1-new");
    turned.faces.reverse();
    session.update(facts(worldOf(turned, body("b2", "k2"))));
    expect(session.getState().subjects[0]!.mark).toEqual(face("b1", 1));
    expect(e.asked.at(-1)!.a).toEqual({ kind: "bodyFace", face: { body: "b1", face: "b1:f0" } });
    const without = { ...turned, faces: turned.faces.filter((f) => f.name !== "b1:f0") };
    session.update(facts(worldOf(without, body("b2", "k2"))));
    expect(session.getState()).toMatchObject({ subjects: [], notice: { kind: "dropped" } });
  });
});

describe("what is gone from the model", () => {
  it("is taken out of the measurement with a remark, and the other pick stays as the first", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    session.click(face("b2", 0), false);
    e.asked[1]!.answer(result(item("k1"), item("k2")));
    await settle();
    session.update(facts(worldOf(body("b2", "k2"))));
    expect(session.getState()).toMatchObject({ phase: "second", notice: { kind: "dropped" } });
    expect(session.getState().subjects.map((s) => s.what)).toEqual([{ kind: "face", body: "b2" }]);
    expect(e.asked.at(-1)!.b).toBeUndefined();
  });

  it("leaves nothing to show when everything picked is gone", () => {
    const { session } = started();
    session.click(face("b1", 0), false);
    session.update(facts(worldOf(body("b2", "k2"))));
    expect(session.getState()).toMatchObject({ phase: "first", subjects: [], result: { kind: "none" }, notice: { kind: "dropped" } });
  });
});

describe("a failure of the engine", () => {
  it("is said, with its message, and is not mistaken for a number", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.refuse(Object.assign(new Error("the kernel is unhappy"), { code: "kernel_failed" }));
    await settle();
    expect(session.getState().result).toEqual({ kind: "failed", code: "kernel_failed", message: "the kernel is unhappy" });
    // Another pick asks anew.
    session.click(face("b2", 0), false);
    expect(e.asked).toHaveLength(2);
    expect(session.getState().result.kind).toBe("waiting");
  });

  it("does not call the engine's lack of a body a failure: the state it measured was another one", async () => {
    const { e, session } = started();
    session.click(face("b1", 0), false);
    e.asked[0]!.refuse(Object.assign(new Error("no such body"), { code: "unknown_body" }));
    await settle();
    expect(e.asked).toHaveLength(2);
    expect(session.getState().result.kind).toBe("waiting");
    e.asked[1]!.refuse(Object.assign(new Error("no such body"), { code: "unknown_body" }));
    await settle();
    expect(session.getState().result.kind).toBe("waiting");
  });
});
