// The align step: its register entry, the kind of a reference, the picks of the dialog, the dialog command (plane, axis and point, the
// direction, copies, edits), the commands `align.create` and `align.edit` and the words of the dialog. Nothing here works out geometry: the engine side
// is in engine/tests/unit/features/align_test.cpp, and the contract rows with the real engine are in tests/unit/engine/kind-rules-contract.test.ts.
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { AlignFeature, Feature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import type { BodyView } from "../../../app/src/model/editors.ts";
import { AlignCommand } from "../../../app/src/steps/align/command.ts";
import { alignAdapter, alignDraftOf, defaultAlignDraft } from "../../../app/src/steps/align/draft.ts";
import { alignFeature, alignStep, alignWantOf } from "../../../app/src/steps/align/feature.ts";
import { alignMissing, alignTargetOf } from "../../../app/src/steps/align/pick.ts";
import { hostOf } from "../../../app/src/steps/align/start.ts";
import { alignClick, alignViewKinds } from "../../../app/src/steps/move/pick.ts";
import { invalidWords, messageReserve } from "../../../app/src/steps/move/messages.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const tde = makeState("de").t;
const ten = makeState("en").t;
const aligns = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is AlignFeature => f.type === "align");
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;

/** Two bodies made from the same sketch (b1 10 mm high, b2 5 mm), and a construction plane, axis and point: enough to name them, nothing is built here. */
function world(): HalfCubeDocument {
  const base = document(rectangle(3));
  const datum = (id: string, type: "constructionPlane" | "constructionAxis" | "constructionPoint"): Feature => {
    const common = { id, name: id, component: "root", visible: true };
    if (type === "constructionPlane") return { ...common, type, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mmQ(5) } };
    if (type === "constructionAxis") return { ...common, type, definition: { kind: "twoPoints", point1: { kind: "originPoint" }, point2: { kind: "originPoint" } } };
    return { ...common, type, definition: { kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p3" } } };
  };
  return {
    ...base,
    components: [{ id: "root", name: "Teil", bodies: [...base.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f3", visible: true }] }],
    timeline: [
      ...base.timeline,
      {
        id: "f3",
        type: "extrude" as const,
        name: "Extrusion2",
        component: "root",
        profile: { sketch: "f1", region: "l1,l2,l3,l4" },
        extent: "oneSide" as const,
        distance: mmQ(5),
        operation: "newBody" as const,
        body: "b2",
      },
      datum("c1", "constructionPlane"),
      datum("c2", "constructionAxis"),
      datum("c3", "constructionPoint"),
    ],
  };
}

const face = (body: string, name: string): GeomRef => ({ kind: "bodyFace", face: { body, face: name } });
const edge = (body: string, name: string): GeomRef => ({ kind: "bodyEdge", edge: { body, edge: name } });
const corner = (body: string, vertex: string): GeomRef => ({ kind: "bodyVertex", vertex: { body, vertex } });
const plane = (p: "xy" | "xz" | "yz"): GeomRef => ({ kind: "originPlane", plane: p });
const axis = (a: "x" | "y" | "z"): GeomRef => ({ kind: "originAxis", axis: a });
const construction = (step: string): GeomRef => ({ kind: "construction", step });
const ORIGIN: GeomRef = { kind: "originPoint" };

function make(doc: HalfCubeDocument = world(), over: Parameters<typeof setup>[0] = {}) {
  const { model, store, commands } = setup(over);
  store.commit(doc);
  const command = new AlignCommand(hostOf(model, { step: (n) => `Ausrichten${n}`, body: (n) => `Körper${n}` }, "an align step"), {});
  return { command, store, commands };
}

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("align")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: 130, button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("what a reference is for an align", () => {
  const doc = world();

  it("is told by the kind of reference: faces and origin planes are planes, edges and sketch lines are axes, corners and sketch points are points", () => {
    expect(alignWantOf(doc, plane("xy"))).toBe("plane");
    expect(alignWantOf(doc, face("b1", "f2:end"))).toBe("plane");
    expect(alignWantOf(doc, axis("x"))).toBe("axis");
    expect(alignWantOf(doc, edge("b1", "f2:side:l1"))).toBe("axis");
    expect(alignWantOf(doc, { kind: "sketchCurve", sketch: "f1", curve: "l1" })).toBe("axis");
    expect(alignWantOf(doc, ORIGIN)).toBe("point");
    expect(alignWantOf(doc, corner("b1", "v1"))).toBe("point");
    expect(alignWantOf(doc, { kind: "sketchPoint", sketch: "f1", point: "p1" })).toBe("point");
  });

  it("tells a construction step by its type in the timeline", () => {
    expect(alignWantOf(doc, construction("c1"))).toBe("plane");
    expect(alignWantOf(doc, construction("c2"))).toBe("axis");
    expect(alignWantOf(doc, construction("c3"))).toBe("point");
  });
});

describe("the picks of the dialog", () => {
  const stubFace = (name: string, surface: string, flat: boolean) => ({ name, refName: name, surface, ...(flat ? { plane: { origin: [0, 0, 0], normal: [0, 0, 1] } } : {}) });
  const bodies = [{ id: "b1", preview: false, faces: [stubFace("f2:end", "plane", true), stubFace("f2:side", "cylinder", false)], edges: [], mesh: { edgePoints: new Float32Array(0) } }] as unknown as readonly BodyView[];
  const view = { bodies, timeline: world().timeline };

  it("fill the bodies first, then from, then to, and let a clicked field jump the queue", () => {
    const empty = { objects: [] as string[], from: null, to: null, active: null };
    expect(alignMissing(empty)).toBe("objects");
    expect(alignMissing({ ...empty, objects: ["b1"] })).toBe("from");
    expect(alignMissing({ ...empty, objects: ["b1"], from: plane("xy") })).toBe("to");
    expect(alignMissing({ ...empty, objects: ["b1"], from: plane("xy"), to: plane("xz") })).toBeNull();
    expect(alignTargetOf({ ...empty, objects: ["b1"], from: plane("xy"), to: plane("xz") })).toBe("objects");
    expect(alignTargetOf({ ...empty, objects: ["b1"], from: plane("xy"), active: "objects" })).toBe("objects");
  });

  it("take a flat face as a plane for from, and the same kind for to, and refuse another kind", () => {
    const flat = { kind: "face", bodyId: "b1", faceId: 0 } as const;
    expect(alignClick(flat, "from", null, false, view)).toEqual({ kind: "geom", target: "from", geom: face("b1", "f2:end") });
    expect(alignClick({ kind: "plane", plane: "xz" }, "to", "plane", false, view)).toEqual({ kind: "geom", target: "to", geom: plane("xz") });
    expect(alignClick({ kind: "construction", stepId: "origin:z" }, "to", "plane", false, view)).toEqual({ kind: "refused", why: "kindMismatch" });
    expect(alignClick({ kind: "construction", stepId: "origin:z" }, "from", null, false, view)).toEqual({ kind: "geom", target: "from", geom: axis("z") });
    expect(alignClick({ kind: "construction", stepId: "origin:z" }, "to", "axis", false, view)).toEqual({ kind: "geom", target: "to", geom: axis("z") });
    expect(alignClick({ kind: "construction", stepId: "origin:point" }, "to", "point", false, view)).toEqual({ kind: "geom", target: "to", geom: ORIGIN });
  });

  it("never take a round face as an axis of an align, a face is a plane there; it chooses its body when it is none", () => {
    const round = { kind: "face", bodyId: "b1", faceId: 1 } as const;
    expect(alignClick(round, "from", null, false, view)).toEqual({ kind: "object", body: "b1" });
    expect(alignClick(round, "to", "axis", false, view)).toEqual({ kind: "object", body: "b1" });
  });

  it("choose a body with a click on it, and with Shift whatever the field is", () => {
    expect(alignClick({ kind: "body", bodyId: "b2" }, "objects", null, false, view)).toEqual({ kind: "object", body: "b2" });
    expect(alignClick({ kind: "plane", plane: "xy" }, "objects", null, false, view)).toEqual({ kind: "refused", why: "objectNeeded" });
    expect(alignClick({ kind: "body", bodyId: "b2" }, "to", "plane", true, view)).toEqual({ kind: "object", body: "b2" });
  });

  it("offer the kinds of the view by what from is", () => {
    expect(alignViewKinds("objects", null)).toEqual(["face"]);
    expect(alignViewKinds("from", null)).toEqual(expect.arrayContaining(["face", "plane", "edge", "vertex", "construction", "sketch", "sketchPoint"]));
    expect(alignViewKinds("to", "plane")).toEqual(["face", "plane", "construction"]);
    expect(alignViewKinds("to", "axis")).toEqual(["face", "edge", "sketch", "construction"]);
    expect(alignViewKinds("to", "point")).toEqual(["face", "vertex", "construction", "sketchPoint"]);
  });
});

describe("the step as a document value", () => {
  it("stores the objects, both references, the direction and the copy, and is read back as a draft", () => {
    const f = alignFeature({ id: "f9", name: "A", objects: ["b1"], from: face("b1", "f2:end"), to: plane("xy"), flip: true, copy: false }, { component: "root" });
    expect(f).toEqual({ component: "root", id: "f9", type: "align", name: "A", objects: ["b1"], from: face("b1", "f2:end"), to: plane("xy"), flip: true, copy: false });
    expect(alignDraftOf(f)).toEqual({ objects: ["b1"], copy: false, from: face("b1", "f2:end"), to: plane("xy"), flip: true });
    expect(defaultAlignDraft(["b2"], true)).toEqual({ objects: ["b2"], copy: true, from: null, to: null, flip: false });
    expect(alignStep({ ...world(), timeline: [...world().timeline, f] }, "f9")).toEqual(f);
    expect(alignStep(world(), "f1")).toBeUndefined();
  });

  it("is incomplete without its references, and the adapter refuses to build a step from an incomplete draft", () => {
    expect(alignAdapter.incomplete(defaultAlignDraft(["b1"]))).toEqual({ kind: "noFrom" });
    expect(alignAdapter.incomplete({ ...defaultAlignDraft(["b1"]), from: plane("xy") })).toEqual({ kind: "noTo" });
    expect(alignAdapter.incomplete({ ...defaultAlignDraft(["b1"]), from: plane("xy"), to: plane("xz") })).toBeNull();
    expect(() => alignAdapter.feature("f9", "A", defaultAlignDraft(["b1"]), { component: "root" })).toThrow(/no references/);
  });

  it("is refused by the document check for references of two kinds, a copy without records and a body no earlier step makes", () => {
    const doc = world();
    const check = (f: AlignFeature) => stepProblems({ ...doc, timeline: [...doc.timeline, f] }, "align").join(" ");
    const ok = alignFeature({ id: "f9", name: "A", objects: ["b1"], from: plane("xy"), to: plane("xz"), flip: false, copy: false }, { component: "root" });
    expect(check(ok)).toBe("");
    expect(check({ ...ok, to: axis("z") })).toContain("to");
    expect(check({ ...ok, to: ORIGIN })).toContain("to");
    expect(check({ ...ok, from: ORIGIN, to: construction("c3") })).toBe("");
    expect(check({ ...ok, from: construction("c1"), to: plane("yz") })).toBe("");
    expect(check({ ...ok, from: construction("c2"), to: plane("yz") })).toContain("to");
    expect(check({ ...ok, copy: true })).toContain("copies 1 bodies, but the components list 0 bodies");
    expect(check({ ...ok, objects: ["b1", "b1"] })).toContain("a second time");
    expect(check({ ...ok, objects: ["b9"] })).toContain("b9");
  });
});

describe("the dialog command", () => {
  it("opens with nothing chosen and cannot confirm until the bodies and both references are chosen; then commits as one undo step", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", objects: [], from: null, to: null, flip: false, copy: false, invalid: { kind: "noObject" } });
    await command.confirm();
    expect(aligns(store.getSnapshot())).toHaveLength(0);
    command.toggleObject("b1");
    expect(command.getState().invalid).toMatchObject({ kind: "noFrom" });
    command.setFrom(face("b1", "f2:end"));
    expect(command.getState().invalid).toMatchObject({ kind: "noTo" });
    await command.confirm();
    expect(aligns(store.getSnapshot())).toHaveLength(0);
    command.setTo(plane("xy"));
    expect(command.getState().invalid).toBeNull();
    const depth = undoDepth(store);
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(aligns(store.getSnapshot())).toMatchObject([{ name: "Ausrichten1", objects: ["b1"], from: face("b1", "f2:end"), to: plane("xy"), flip: false, copy: false }]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("empties to when from becomes another kind, keeps it for the same kind, and switches the direction off for a point", () => {
    const { command } = make();
    command.begin({ objects: ["b1"] });
    command.setFrom(face("b1", "f2:end"));
    command.setTo(plane("xy"));
    command.setFlip(true);
    command.setFrom(plane("xz"));
    expect(command.getState()).toMatchObject({ from: plane("xz"), to: plane("xy"), flip: true });
    command.setFrom(axis("x"));
    expect(command.getState()).toMatchObject({ from: axis("x"), to: null, flip: true, invalid: { kind: "noTo" } });
    command.setTo(edge("b2", "f3:side:l1"));
    command.setFrom(ORIGIN);
    expect(command.getState()).toMatchObject({ from: ORIGIN, to: null, flip: false });
    // A construction point is a point, a construction plane a plane.
    command.setTo(construction("c3"));
    expect(command.getState().invalid).toBeNull();
    command.setFrom(construction("c1"));
    expect(command.getState()).toMatchObject({ to: null });
    command.setFrom(null);
    expect(command.getState().invalid).toMatchObject({ kind: "noFrom" });
    command.cancel();
  });

  it("takes the direction, an axis reversed or the faces turned the same way, into the step", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"] });
    command.setFrom(axis("x"));
    command.setTo(axis("y"));
    command.setFlip(true);
    await command.confirm();
    expect(aligns(store.getSnapshot())).toMatchObject([{ from: axis("x"), to: axis("y"), flip: true }]);
  });

  it("copies: a body record per object, listed by the step; edited it follows the objects", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1", "b2"], copy: true });
    command.setFrom(face("b1", "f2:end"));
    command.setTo(plane("xy"));
    await command.confirm();
    const doc = store.getSnapshot();
    const step = aligns(doc)[0]!;
    const records = doc.components[0]!.bodies.filter((b) => b.createdBy === step.id);
    expect(records.map((b) => b.name)).toEqual(["Körper3", "Körper4"]);
    expect(stepProblems(doc, "align")).toEqual([]);
    command.edit(step.id);
    expect(command.getState()).toMatchObject({ mode: "edit", objects: ["b1", "b2"], copy: true, from: face("b1", "f2:end"), to: plane("xy") });
    command.setCopy(false);
    await command.confirm();
    expect(store.getSnapshot().components[0]!.bodies.filter((b) => b.createdBy === step.id)).toHaveLength(0);
  });

  it("refuses to stop making a copy a later step still uses", async () => {
    const { command, store } = make();
    command.begin({ objects: ["b1"], copy: true });
    command.setFrom(ORIGIN);
    command.setTo(corner("b2", "v1"));
    await command.confirm();
    const step = aligns(store.getSnapshot())[0]!;
    const copy = store.getSnapshot().components[0]!.bodies.find((b) => b.createdBy === step.id)!;
    command.begin({ objects: [copy.id] });
    command.setFrom(ORIGIN);
    command.setTo(construction("c3"));
    await command.confirm();
    command.edit(step.id);
    command.setCopy(false);
    expect(command.getState().invalid).toMatchObject({ kind: "bodyInUse", body: copy.id });
    command.cancel();
  });

  it("cancels without a change, and opens nothing for a step that is no align", () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    command.begin({ objects: ["b1"] });
    command.setFrom(plane("xy"));
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
    expect(() => command.edit("f1")).toThrow(/no align step/);
    expect(command.getState().phase).toBe("idle");
  });

  it("answers a change without a dialog with nothing", () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.setFrom(plane("xy"));
    command.setTo(plane("xz"));
    command.setFlip(true);
    command.activate("to");
    expect(command.getState()).toMatchObject({ phase: "idle", from: null, to: null, flip: false, active: null });
    expect(store.getSnapshot()).toBe(before);
  });

  it("lets the user aim the next click at a field, and gives the choice back with null", () => {
    const { command } = make();
    command.begin({ objects: ["b1"] });
    command.activate("to");
    expect(alignTargetOf(command.getState())).toBe("to");
    command.setFrom(plane("xy"));
    expect(command.getState().active).toBeNull();
    command.activate("objects");
    expect(alignTargetOf(command.getState())).toBe("objects");
    command.activate(null);
    expect(alignTargetOf(command.getState())).toBe("to");
    command.cancel();
  });

  it("shows the failure of the engine's preview in the state, and keeps the values", async () => {
    const { command, store } = make(world(), { stepProblem: (s) => (s.type === "align" ? { code: "align_degenerate", message: "refused (test)", refs: [s.id] } : null) });
    command.begin({ objects: ["b1"] });
    command.setFrom(plane("xy"));
    command.setTo(plane("xz"));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "align_degenerate" } });
    await command.confirm();
    expect(command.getState()).toMatchObject({ phase: "dialog", failure: { kind: "rejected" }, objects: ["b1"], from: plane("xy"), to: plane("xz") });
    expect(aligns(store.getSnapshot())).toHaveLength(0);
    command.cancel();
  });
});

describe("the commands", () => {
  it("align.create aligns a plane, an axis and a point as one undo step each", async () => {
    const { commands, store } = setup();
    store.commit(world());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("align.create", { objects: ["b1"], from: face("b1", "f2:end"), to: plane("xy") }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "align", objects: ["b1"], from: face("b1", "f2:end"), to: plane("xy"), flip: false, copy: false });
    expect(r.bodies).toEqual([]);
    expect(undoDepth(store)).toBe(depth + 1);
    okResult(await commands.run("align.create", { objects: ["b1"], from: edge("b1", "f2:side:l1"), to: axis("z"), flip: true }));
    expect(last(store.getSnapshot())).toMatchObject({ from: edge("b1", "f2:side:l1"), to: axis("z"), flip: true });
    okResult(await commands.run("align.create", { objects: ["b2"], from: corner("b2", "v1"), to: construction("c3") }));
    expect(last(store.getSnapshot())).toMatchObject({ from: corner("b2", "v1"), to: construction("c3"), flip: false });
  });

  it("align.create with copy lists the copies as bodies of the step and returns their ids", async () => {
    const { commands, store } = setup();
    store.commit(world());
    const r = okResult<{ feature: string; bodies: string[] }>(await commands.run("align.create", { objects: ["b1", "b2"], copy: true, from: ORIGIN, to: construction("c3") }));
    const made = store.getSnapshot().components[0]!.bodies.filter((b) => b.createdBy === r.feature);
    expect(made.map((b) => b.id)).toEqual(r.bodies);
    expect(r.bodies).toHaveLength(2);
    expect(stepProblems(store.getSnapshot(), "align")).toEqual([]);
  });

  it("align.create refuses references of two kinds, a flip of a point, and shapes no reference has, leaving the document alone", async () => {
    const { commands, store } = setup();
    store.commit(world());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("align.create", params)).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ objects: ["b1"], from: plane("xy"), to: axis("z") }, "kindMismatch");
    await issue({ objects: ["b1"], from: ORIGIN, to: construction("c3"), flip: true }, "notAllowed");
    expect(await commands.run("align.create", { objects: ["b1"], from: { kind: "originPlane" }, to: plane("xy") })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("align.create", { objects: ["b1"], from: plane("xy") })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("align.create", { objects: [], from: plane("xy"), to: plane("xz") })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("align.create", { objects: ["b9"], from: plane("xy"), to: plane("xz") })).toMatchObject({ ok: false });
    expect(store.getSnapshot()).toBe(before);
  });

  it("align.create commits nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "align" ? { code: "extent_exceeded", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(world());
    const before = store.getSnapshot();
    expect(await commands.run("align.create", { objects: ["b1"], from: plane("xy"), to: plane("xz") })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "extent_exceeded" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("align.edit changes the values in place as one undo step, keeps what is not named, and refuses a step that is not an align", async () => {
    const { commands, store } = setup();
    store.commit(world());
    const made = okResult<{ feature: string }>(await commands.run("align.create", { objects: ["b1"], from: plane("xy"), to: plane("xz") }));
    const depth = undoDepth(store);
    okResult(await commands.run("align.edit", { feature: made.feature, flip: true }));
    expect(aligns(store.getSnapshot())).toMatchObject([{ id: made.feature, objects: ["b1"], from: plane("xy"), to: plane("xz"), flip: true }]);
    expect(undoDepth(store)).toBe(depth + 1);
    // Another kind of from needs another kind of to: naming only one of them is refused, naming both works.
    expect(await commands.run("align.edit", { feature: made.feature, from: axis("x") })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    okResult(await commands.run("align.edit", { feature: made.feature, from: ORIGIN, to: construction("c3") }));
    expect(aligns(store.getSnapshot())[0]).toMatchObject({ from: ORIGIN, to: construction("c3"), flip: false });
    okResult(await commands.run("align.edit", { feature: made.feature, copy: true, objects: ["b1", "b2"] }));
    expect(store.getSnapshot().components[0]!.bodies.filter((b) => b.createdBy === made.feature)).toHaveLength(2);
    expect(await commands.run("align.edit", { feature: "f99", flip: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("align.edit", { feature: "f1", flip: true })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("align.create is not available without a body; align.edit needs an align step", async () => {
    const { commands, store } = setup();
    expect(await commands.run("align.create", { objects: ["b1"], from: plane("xy"), to: plane("xz") })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    store.commit(world());
    expect(await commands.run("align.edit", { feature: "f9", flip: true })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(world());
    let seed = 99;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    const refs: GeomRef[] = [plane("xy"), plane("yz"), axis("x"), axis("z"), ORIGIN, construction("c1"), construction("c2"), construction("c3"), face("b1", "f2:end"), edge("b2", "f3:side:l1"), corner("b1", "v1")];
    let made = 0;
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = { objects: pick([["b1"], ["b2"], ["b1", "b2"], ["b1", "b1"], ["b9"], []]), from: pick(refs), to: pick(refs) };
      if (next() < 0.5) params.flip = pick([true, false, "yes"]);
      if (next() < 0.4) params.copy = pick([true, false]);
      const answer = await commands.run("align.create", params);
      made += answer.ok ? 1 : 0;
      expect(answer.ok || answer.error.code.length > 0).toBe(true);
    }
    expect(stepProblems(store.getSnapshot(), "align")).toEqual([]);
    expect(aligns(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the words of the dialog", () => {
  const doc = world();

  it("says why OK is off with the names of bodies and steps, and in both languages", () => {
    expect(invalidWords(tde, "align", null, doc)).toBeNull();
    expect(invalidWords(tde, "align", { kind: "noObject" }, doc)).toBe("Wähle die Körper, die ausgerichtet werden.");
    expect(invalidWords(tde, "align", { kind: "noFrom" }, doc)).toBe("Wähle, was ausgerichtet wird.");
    expect(invalidWords(ten, "align", { kind: "noTo" }, doc)).toBe("Choose where it is aligned to.");
    const inUse = invalidWords(tde, "align", { kind: "bodyInUse", body: "b2", steps: ["f3"] }, doc) ?? "";
    expect(inUse).toContain("Körper2");
    expect(inUse).toContain("Extrusion2");
    expect(inUse).not.toMatch(/\bb2\b|\bf3\b/);
  });

  it("reserves room for the longest message of the dialog, in both languages", () => {
    for (const t of [tde, ten]) {
      const texts = messageReserve(t, "align", t === tde);
      expect(texts.length).toBeGreaterThan(10);
      expect(texts.every((x) => x.length > 0 && !x.includes("{"))).toBe(true);
    }
  });

  it("has the same keys in German and English", () => {
    const keys = (o: unknown, prefix = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    const steps = (language: typeof catalogues.de) => keys((language.steps as Record<string, unknown>)["align"]).sort();
    expect(steps(catalogues.en)).toEqual(steps(catalogues.de));
    expect(keys(catalogues.de.commands.align).sort()).toEqual(keys(catalogues.en.commands.align).sort());
  });
});
