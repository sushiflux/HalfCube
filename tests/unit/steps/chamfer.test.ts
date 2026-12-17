// The chamfer step: its register entry, the number form, the step as a document value, the document rules, the picks of the dialog (what a
// click on an edge or on the chamfer face means against the body before the step), the commands `chamfer.create` and `chamfer.edit` and the dialog
// command. The edges are only references: nothing here works out geometry (the engine's side is tests/unit/engine/chamfer-engine.test.ts).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { BodyEdgeRef, ChamferFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { ChamferCommand } from "../../../app/src/steps/chamfer/command.ts";
import { chamferFeature, chamferSet, chamferStep, withChamfer, type ChamferSetDraft } from "../../../app/src/steps/chamfer/feature.ts";
import { defaultSetForm, fieldsOfKind, readSetForm, setFormOf } from "../../../app/src/steps/chamfer/form.ts";
import { baseEdgeOf, chainHover, edgeRefsOfSelection, setMarks, type PickWorld, type ShownBody } from "../../../app/src/steps/chamfer/pick-world.ts";
import { defaultSetDraft, hostOf } from "../../../app/src/steps/chamfer/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import type { ChainBody } from "../../../app/src/steps/common/edge-chain.ts";
import { faceJoinDocument, mmQ } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const degQ = (value: number) => ({ value, unit: "deg" as const });
const ctx = { settings: faceJoinDocument().settings, decimalComma: false };
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const chamfers = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is ChamferFeature => f.type === "chamfer");
const e1: BodyEdgeRef = { body: "b1", edge: "f2:end:l1" };
const e2: BodyEdgeRef = { body: "b1", edge: "f2:end:l2" };
const e3: BodyEdgeRef = { body: "b1", edge: "f2:lateral:p1" };

describe("the register", () => {
  it("is a button of the group Ändern after the fillet and has its commands", () => {
    const d = descriptorOf("chamfer")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: 20, button: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the form", () => {
  it("starts at 10 mm on both distances and 45 degrees, and reads only the fields of the kind", () => {
    const form = defaultSetForm(ctx);
    expect([form.distance.text, form.distance2.text, form.angle.text]).toEqual(["10", "10", "45"]);
    expect(readSetForm(form, "equal", ctx)).toEqual({ errors: {}, distance: mmQ(10) });
    expect(readSetForm(form, "twoDistances", ctx)).toEqual({ errors: {}, distance: mmQ(10), distance2: mmQ(10) });
    expect(readSetForm(form, "distanceAngle", ctx)).toEqual({ errors: {}, distance: mmQ(10), angle: degQ(45) });
    expect(fieldsOfKind("distanceAngle")).toEqual(["distance", "angle"]);
    // The field of another kind may hold anything: it is not read.
    const messy = { ...form, angle: { text: "abc", written: null }, distance2: { text: "", written: null } };
    expect(readSetForm(messy, "equal", ctx).errors).toEqual({});
  });

  it("names why a field does not read: not a number, 0, below the shortest distance, an angle outside 0 to 90", () => {
    const form = defaultSetForm(ctx);
    const read = (change: Partial<typeof form>, kind: Parameters<typeof readSetForm>[1]) => readSetForm({ ...form, ...change }, kind, ctx).errors;
    expect(read({ distance: { text: "abc", written: null } }, "equal")).toMatchObject({ distance: { kind: "parse", parse: { error: "notANumber" } } });
    expect(read({ distance: { text: "0", written: null } }, "equal")).toMatchObject({ distance: { kind: "parse" } });
    expect(read({ distance: { text: "0.0005", written: null } }, "equal")).toEqual({ distance: { kind: "tooShort" } });
    expect(read({ distance: { text: "0.001", written: null } }, "equal")).toEqual({});
    expect(read({ distance2: { text: "0.0001", written: null } }, "twoDistances")).toEqual({ distance2: { kind: "tooShort" } });
    expect(read({ angle: { text: "90", written: null } }, "distanceAngle")).toEqual({ angle: { kind: "angleRange" } });
    expect(read({ angle: { text: "89.9", written: null } }, "distanceAngle")).toEqual({});
    expect(read({ angle: { text: "0", written: null } }, "distanceAngle")).toMatchObject({ angle: { kind: "parse" } });
  });

  it("keeps the exact value of a text the program wrote, and reads a typed one again", () => {
    const set = chamferSet({ edges: [e1], kind: "twoDistances", distance: mmQ(38.1), distance2: mmQ(12.7), flip: false });
    const inch = { settings: { ...ctx.settings, lengthUnit: "in" as const }, decimalComma: false };
    const form = setFormOf(set, inch);
    expect(readSetForm(form, "twoDistances", inch)).toEqual({ errors: {}, distance: mmQ(38.1), distance2: mmQ(12.7) });
    expect(readSetForm({ ...form, distance: { ...form.distance, text: "1" } }, "twoDistances", inch).distance).toEqual(mmQ(25.4));
  });
});

describe("the step as a document value", () => {
  const draft = (change: Partial<ChamferSetDraft> = {}): ChamferSetDraft => ({ ...defaultSetDraft([e1]), ...change });

  it("stores the values of the kind only, and a flip only where a first face exists", () => {
    expect(chamferSet(draft({ distance2: mmQ(4), angle: degQ(30), flip: true }))).toEqual({ edges: [e1], kind: "equal", distance: mmQ(10) });
    expect(chamferSet(draft({ kind: "twoDistances", distance2: mmQ(4), angle: degQ(30), flip: true }))).toEqual({ edges: [e1], kind: "twoDistances", distance: mmQ(10), distance2: mmQ(4), flip: true });
    expect(chamferSet(draft({ kind: "distanceAngle", distance2: mmQ(4), angle: degQ(30) }))).toEqual({ edges: [e1], kind: "distanceAngle", distance: mmQ(10), angle: degQ(30) });
  });

  it("is appended once and replaced in place afterwards", () => {
    const doc = faceJoinDocument();
    const step = chamferFeature({ id: "f9", name: "Fase1", sets: [draft()] }, { component: "root" });
    const added = withChamfer(doc, step);
    expect(last(added)).toMatchObject({ id: "f9", type: "chamfer", component: "root" });
    const again = withChamfer(added, chamferFeature({ id: "f9", name: "Fase1", sets: [draft({ distance: mmQ(3) })] }, { component: "root" }));
    expect(chamfers(again)).toHaveLength(1);
    expect(chamferStep(again, "f9")?.sets[0]?.distance).toEqual(mmQ(3));
    expect(stepProblems(again, "chamfer")).toEqual([]);
  });

  it("is refused by the document check for what the engine would refuse too", () => {
    const doc = faceJoinDocument();
    const problems = (sets: ChamferSetDraft[]) => stepProblems(withChamfer(doc, chamferFeature({ id: "f9", name: "Fase1", sets }, { component: "root" })), "chamfer").join(" ");
    expect(problems([])).toContain("sets");
    expect(problems([draft({ edges: [e1, { body: "b2", edge: "f9:end:l1" }] })])).toContain("all its parts are of that body");
    expect(problems([draft(), draft({ edges: [e1] })])).toContain("an edge belongs to one set");
    expect(problems([draft({ distance: mmQ(0) })])).toContain("at least");
    expect(problems([draft({ kind: "distanceAngle", angle: degQ(90) })])).toContain("greater than 0 and less than 90");
    expect(problems([draft({ kind: "distanceAngle", angle: degQ(0) })])).toContain("greater than 0 and less than 90");
    expect(problems([draft({ kind: "twoDistances" })])).toContain("distance2");
    // A stored flip on an equal chamfer is refused, so a hand-made step that has one does not reach the engine.
    const flipped = withChamfer(doc, { ...chamferFeature({ id: "f9", name: "Fase1", sets: [draft()] }, { component: "root" }), sets: [{ edges: [e1], kind: "equal", distance: mmQ(1), flip: true }] });
    expect(stepProblems(flipped, "chamfer").join(" ")).toContain("flip");
  });
});

// The body as the steps before the chamfer f9 left it, and the body the view shows with the chamfer previewed: the chamfered edge p1 is gone from it, the
// chamfer face f9:chamfer:f2:lateral:p1 and the edge between it and the top stand in its place.
const baseBodies: ChainBody[] = [
  {
    id: "b1",
    preview: false,
    edges: [
      { name: "f2:end:l1", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:end:l2", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:lateral:p1", pointStart: 0, pointCount: 2 },
      { name: "f2:lateral:p2", refName: "f2:lateral:p2", pointStart: 0, pointCount: 2 },
    ],
  },
];
const shownOf = (step: string): ShownBody[] => [
  {
    id: "b1",
    edges: [
      { name: "f2:end:l1", chain: 1, pointStart: 0, pointCount: 2 },
      { name: "f2:end:l2", chain: 1, pointStart: 0, pointCount: 2 },
      { name: `${step}:edge:f2:end|${step}:chamfer:f2:lateral:p1`, pointStart: 0, pointCount: 2 },
      { name: "f2:lateral:p2", pointStart: 0, pointCount: 2 },
    ],
    faces: [{ name: "f2:end" }, { name: `${step}:chamfer:f2:lateral:p1` }] as unknown as BodyView["faces"],
  },
];
const shownBodies = shownOf("f9");
const world: PickWorld = { featureId: "f9", base: baseBodies };

describe("the picks of the dialog", () => {
  it("takes an edge of the shown body as the base edge of the same name, a chamfer face as the edge it was made from", () => {
    expect(baseEdgeOf({ kind: "edge", bodyId: "b1", edgeId: 1 }, shownBodies, world)).toEqual({ ref: { kind: "edge", bodyId: "b1", edgeId: 1 } });
    expect(baseEdgeOf({ kind: "face", bodyId: "b1", faceId: 1 }, shownBodies, world)).toEqual({ ref: { kind: "edge", bodyId: "b1", edgeId: 2 } });
  });

  it("refuses what is no edge of the body before the step: a face, an edge the step made, a body the base does not have", () => {
    expect(baseEdgeOf({ kind: "face", bodyId: "b1", faceId: 0 }, shownBodies, world)).toEqual({ refusal: "notEdge" });
    expect(baseEdgeOf({ kind: "edge", bodyId: "b1", edgeId: 2 }, shownBodies, world)).toEqual({ refusal: "madeByStep" });
    expect(baseEdgeOf({ kind: "edge", bodyId: "b2", edgeId: 0 }, shownBodies, world)).toEqual({ refusal: "notEdge" });
    expect(baseEdgeOf({ kind: "body", bodyId: "b1" }, shownBodies, world)).toEqual({ refusal: "notEdge" });
  });

  it("marks what a set chamfers in the shown body: the edge while it is there, the chamfer face made from it, and the whole chain", () => {
    expect(setMarks([{ edges: [e3] }], shownBodies, world)).toEqual([{ kind: "face", bodyId: "b1", faceId: 1 }]);
    expect(setMarks([{ edges: [e1] }], shownBodies, world)).toEqual([
      { kind: "edge", bodyId: "b1", edgeId: 0 },
      { kind: "edge", bodyId: "b1", edgeId: 1 },
    ]);
    // Two sets naming the same chain mark it once.
    expect(setMarks([{ edges: [e1] }, { edges: [e2] }], shownBodies, world)).toHaveLength(2);
  });

  it("marks the whole chain under the pointer, also from the chamfer face", () => {
    const hover = chainHover(
      () => shownBodies,
      () => world,
    );
    expect(hover({ kind: "edge", bodyId: "b1", edgeId: 0 })).toEqual([
      { kind: "edge", bodyId: "b1", edgeId: 0 },
      { kind: "edge", bodyId: "b1", edgeId: 1 },
    ]);
    expect(hover({ kind: "face", bodyId: "b1", faceId: 1 })).toEqual([{ kind: "face", bodyId: "b1", faceId: 1 }]);
    expect(hover({ kind: "face", bodyId: "b1", faceId: 0 })).toEqual([]);
  });

  it("starts a new step with the selected edges, one name per chain", () => {
    const selected = edgeRefsOfSelection(
      [
        { kind: "edge", bodyId: "b1", edgeId: 0 },
        { kind: "edge", bodyId: "b1", edgeId: 1 },
        { kind: "edge", bodyId: "b1", edgeId: 3 },
        { kind: "face", bodyId: "b1", faceId: 0 },
      ],
      shownBodies,
      { featureId: "", base: baseBodies },
    );
    expect(selected).toEqual([e1, { body: "b1", edge: "f2:lateral:p2" }]);
  });
});

describe("the commands", () => {
  it("create an equal chamfer of 10 mm as one undo step", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("chamfer.create", { sets: [{ edges: [e1] }] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "chamfer", name: "Fase1", sets: [{ edges: [e1], kind: "equal", distance: mmQ(10) }] });
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("take the kinds with their own values, and sets with their own kinds", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    okResult(
      await commands.run("chamfer.create", {
        sets: [
          { edges: [e1], kind: "twoDistances", distance: "2", distance2: "4", flip: true },
          { edges: [e2], kind: "distanceAngle", distance: "3", angle: "30" },
          { edges: [e3], distance: "1.5" },
        ],
      }),
    );
    expect(chamfers(store.getSnapshot())[0]?.sets).toEqual([
      { edges: [e1], kind: "twoDistances", distance: mmQ(2), distance2: mmQ(4), flip: true },
      { edges: [e2], kind: "distanceAngle", distance: mmQ(3), angle: degQ(30) },
      { edges: [e3], kind: "equal", distance: mmQ(1.5) },
    ]);
  });

  it("refuse values and references that cannot be a chamfer, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    const issue = (set: Record<string, unknown>, code: string) =>
      expect(commands.run("chamfer.create", { sets: [{ edges: [e1], ...set }] })).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ distance: "0" }, "notPositive");
    await issue({ distance: "0.0001" }, "tooShort");
    await issue({ distance2: "3" }, "notAllowed");
    await issue({ angle: "30" }, "notAllowed");
    await issue({ flip: true }, "notAllowed");
    await issue({ kind: "distanceAngle", angle: "90" }, "angleRange");
    await issue({ kind: "distanceAngle", angle: "0" }, "notPositive");
    await issue({ kind: "twoDistances", distance2: "0.0001" }, "tooShort");
    expect(await commands.run("chamfer.create", { sets: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("chamfer.create", { sets: [{ edges: [] }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("chamfer.create", { sets: [{ edges: [e1, e1] }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("chamfer.create", { sets: [{ edges: [e1] }, { edges: [e1] }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("chamfer.create", { sets: [{ edges: [e1, { body: "b2", edge: "f1:end:l1" }] }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "oneBody" }] } } });
    expect(await commands.run("chamfer.create", { sets: [{ edges: [{ body: "b9", edge: "f1:end:l1" }] }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "chamfer" ? { code: "chamfer_failed", message: "refused (test)", refs: ["f2:end:l1"], values: { set: 1, distance: 45, distance2: 45 } } : null) });
    store.commit(faceJoinDocument());
    const before = store.getSnapshot();
    expect(await commands.run("chamfer.create", { sets: [{ edges: [e1] }] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "chamfer_failed" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the sets in place as one undo step, keeps what it is not given, and refuse a step that is not a chamfer", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    const made = okResult<{ feature: string }>(await commands.run("chamfer.create", { sets: [{ edges: [e1], kind: "twoDistances", distance: "2", distance2: "5", flip: true }] }));
    const depth = undoDepth(store);
    // Only the first distance is given: the kind, the second distance and the flip of the old set stay.
    okResult(await commands.run("chamfer.edit", { feature: made.feature, sets: [{ edges: [e1], distance: "3" }] }));
    expect(chamfers(store.getSnapshot())).toHaveLength(1);
    expect(chamferStep(store.getSnapshot(), made.feature)?.sets).toEqual([{ edges: [e1], kind: "twoDistances", distance: mmQ(3), distance2: mmQ(5), flip: true }]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("chamfer.edit", { feature: made.feature, sets: [{ edges: [e1, e2], kind: "equal", distance: "1" }] }));
    expect(chamferStep(store.getSnapshot(), made.feature)?.sets).toEqual([{ edges: [e1, e2], kind: "equal", distance: mmQ(1) }]);
    expect(await commands.run("chamfer.edit", { feature: "f99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("chamfer.edit", { feature: "f2" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(faceJoinDocument());
    let seed = 4711;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const set: Record<string, unknown> = { edges: pick([[e1], [e2, e3], [], [e1, e1], [{ body: "b9", edge: "x" }]]), distance: pick(["1", "0", "-3", "0.0001", "abc", "250", "2 mm", "1e9", ""]) };
      if (next() < 0.7) set.kind = pick(["equal", "twoDistances", "distanceAngle", "bogus"]);
      if (next() < 0.5) set.distance2 = pick(["2", "0", "x"]);
      if (next() < 0.5) set.angle = pick(["30", "90", "0", "-5"]);
      if (next() < 0.3) set.flip = pick([true, false]);
      const answer = await commands.run("chamfer.create", { sets: next() < 0.2 ? [set, set] : [set] });
      made += answer.ok ? 1 : 0;
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes.every((code) => code.length > 0)).toBe(true);
    // Whatever came out of it is a valid document.
    expect(stepProblems(store.getSnapshot(), "chamfer")).toEqual([]);
    expect(chamfers(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make(options: Parameters<typeof setup>[0] = {}) {
    const { model, store } = setup(options);
    store.commit(faceJoinDocument());
    const host = hostOf(model, { step: (n) => `Fase${n}` });
    const command = new ChamferCommand(host, { decimalComma: false, settings: () => store.getSnapshot().settings });
    return { command, store };
  }
  const steps = (store: ReturnType<typeof make>["store"]) => chamfers(store.getSnapshot());
  // What the view shows with the preview of the step the dialog makes: the edges and faces carry the id of that step.
  const shown = (command: ChamferCommand) => shownOf(command.getState().featureId ?? "");
  const edgeAt = (edgeId: number) => ({ kind: "edge" as const, bodyId: "b1", edgeId });

  it("opens with its edges and the start values, and commits once", async () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin({ edges: [e1], base: baseBodies });
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", baseReady: true, sets: [{ kind: "equal", edges: [e1], flip: false, form: { distance: { text: "10" } } }] });
    command.setText(0, "distance", "3");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toMatchObject([{ name: "Fase1", sets: [{ edges: [e1], kind: "equal", distance: mmQ(3) }] }]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("cannot confirm until an edge is chosen, and an empty extra set blocks OK until it is filled or taken out", async () => {
    const { command, store } = make();
    command.begin({ base: baseBodies });
    expect(command.getState().invalid).toEqual({ kind: "noEdges" });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    expect(command.pickEdge(edgeAt(0), shown(command))).toBe("added");
    expect(command.getState().invalid).toBeNull();
    command.addSet();
    expect(command.getState()).toMatchObject({ active: 1, invalid: { kind: "emptySet", set: 2 } });
    await command.confirm();
    expect(steps(store)).toHaveLength(0);
    command.removeSetAt(1);
    expect(command.getState()).toMatchObject({ active: 0, invalid: null });
    command.cancel();
  });

  it("chooses an edge with its whole chain, takes it out with a second click, and keeps one body", () => {
    const { command } = make();
    command.begin({ base: baseBodies });
    expect(command.pickEdge(edgeAt(0), shown(command))).toBe("added");
    // The second edge of the chain is the chain already chosen: a click on it takes the chain out, never names it twice.
    expect(command.pickEdge(edgeAt(1), shown(command))).toBe("removed");
    expect(command.getState().sets[0]?.edges).toEqual([]);
    expect(command.pickEdge(edgeAt(3), shown(command))).toBe("added");
    expect(command.pickEdge({ kind: "face", bodyId: "b1", faceId: 1 }, shown(command))).toBe("added");
    expect(command.getState().sets[0]?.edges).toEqual([{ body: "b1", edge: "f2:lateral:p2" }, e3]);
    // A click on the chamfer face takes its edge out again.
    expect(command.pickEdge({ kind: "face", bodyId: "b1", faceId: 1 }, shown(command))).toBe("removed");
    expect(command.pickEdge({ kind: "face", bodyId: "b1", faceId: 0 }, shown(command))).toBe("notEdge");
    expect(command.pickEdge(edgeAt(2), shown(command))).toBe("madeByStep");
    command.cancel();
  });

  it("answers notReady while the body before the step is not known yet", () => {
    const { command } = make();
    command.begin({ edges: [e1] });
    expect(command.pickWorld()).toBeNull();
    expect(command.pickEdge(edgeAt(0), shown(command))).toBe("notReady");
    command.setBase(baseBodies);
    expect(command.pickWorld()).toEqual({ featureId: command.getState().featureId, base: baseBodies });
    command.cancel();
  });

  it("gives each kind its own values and drops the flip when the kind has no first face", async () => {
    const { command, store } = make();
    command.begin({ edges: [e1], base: baseBodies });
    command.setKind(0, "twoDistances");
    command.setFlip(0, true);
    command.setText(0, "distance2", "4");
    expect(command.getState().sets[0]).toMatchObject({ kind: "twoDistances", flip: true });
    command.setKind(0, "equal");
    expect(command.getState().sets[0]).toMatchObject({ kind: "equal", flip: false });
    // A flip on an equal chamfer is ignored.
    command.setFlip(0, true);
    expect(command.getState().sets[0]?.flip).toBe(false);
    command.setKind(0, "distanceAngle");
    command.setText(0, "angle", "30");
    await command.confirm();
    expect(steps(store)).toMatchObject([{ sets: [{ kind: "distanceAngle", distance: mmQ(10), angle: degQ(30) }] }]);
    expect(steps(store)[0]?.sets[0]).not.toHaveProperty("distance2");
  });

  it("shows a number that does not read once it was used, pauses the preview, and does not commit it", async () => {
    const { command, store } = make();
    command.begin({ edges: [e1], base: baseBodies });
    command.setText(0, "distance", "0.0001");
    expect(command.getState()).toMatchObject({ touched: true, sets: [{ errors: { distance: { kind: "tooShort" } } }] });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(steps(store)).toHaveLength(0);
    command.setText(0, "distance", "abc");
    expect(command.getState().sets[0]?.errors.distance).toMatchObject({ kind: "parse" });
    command.setKind(0, "distanceAngle");
    command.setText(0, "angle", "95");
    expect(command.getState().sets[0]?.errors.angle).toEqual({ kind: "angleRange" });
    command.cancel();
    expect(steps(store)).toHaveLength(0);
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    command.begin({ edges: [e1], base: baseBodies });
    command.setText(0, "distance", "5");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(steps(store)).toHaveLength(0);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place; repick clears its edges", async () => {
    const { command, store } = make();
    command.begin({ edges: [e1], base: baseBodies });
    command.addSet();
    command.pickEdge(edgeAt(3), shown(command));
    command.setKind(1, "twoDistances");
    command.setFlip(1, true);
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({
      mode: "edit",
      featureId: id,
      sets: [
        { edges: [e1], kind: "equal" },
        { edges: [{ body: "b1", edge: "f2:lateral:p2" }], kind: "twoDistances", flip: true },
      ],
    });
    command.setText(0, "distance", "4");
    // The stand-in engine answers the base after a moment: wait for it before OK, as the real dialog does.
    await new Promise((resolve) => setTimeout(resolve, 0));
    await command.confirm();
    expect(steps(store)).toHaveLength(1);
    expect(steps(store)[0]?.sets[0]).toMatchObject({ distance: mmQ(4) });
    expect(steps(store)[0]?.sets[1]).toMatchObject({ kind: "twoDistances", flip: true });
    command.edit(id, { repick: true });
    expect(command.getState().sets.map((s) => s.edges)).toEqual([[], []]);
    expect(command.getState().invalid).toEqual({ kind: "noEdges" });
    command.cancel();
  });

  it("says a refusal of the engine and commits nothing", async () => {
    const { command, store } = make({ stepProblem: (s) => (s.type === "chamfer" ? { code: "chamfer_failed", message: "refused (test)", refs: ["f2:end:l1"], values: { set: 1, distance: 45, distance2: 45 } } : null) });
    command.begin({ edges: [e1], base: baseBodies });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "chamfer_failed" } });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(command.getState().failure).toMatchObject({ kind: "rejected", problem: { code: "chamfer_failed" } });
    expect(steps(store)).toHaveLength(0);
    command.cancel();
  });
});
