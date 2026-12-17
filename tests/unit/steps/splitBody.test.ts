// The split body step: its register entry, the step as a document value with the body records of its further pieces, the commands
// `splitBody.create` and `splitBody.edit`, the dialog command, and the editor that lists as many bodies as the engine says there are pieces. Nothing here
// works out geometry: the stand-in engine answers split_pieces_changed with a piece count the test sets, the way the real engine does (its side is
// engine/tests/unit/features/split_body_test.cpp).
import { describe, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { Body, HalfCubeDocument, ScaleFeature, SplitBodyFeature, SplitTool } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { SplitCommand, type CommittedStep } from "../../../app/src/steps/split-common/command.ts";
import { piecesOf } from "../../../app/src/steps/split-common/editor.ts";
import { splitBodyFeature, withSplitBody } from "../../../app/src/steps/splitBody/feature.ts";
import { commandKind, defaultDraft, draftOf, hostOf } from "../../../app/src/steps/splitBody/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { fakeEngine, okResult, undoDepth } from "../commands/helpers.ts";

const yz: SplitTool = { kind: "plane", plane: { kind: "originPlane", plane: "yz" } };
const xz: SplitTool = { kind: "plane", plane: { kind: "originPlane", plane: "xz" } };
const sideFace: SplitTool = { kind: "face", face: { body: "b2", face: "f10:side:1" } };

/** The box of the samples: b1 (extrusion f2) and b2 (box f10). */
const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const splits = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is SplitBodyFeature => f.type === "splitBody");
const madeBy = (doc: HalfCubeDocument, step: string) => doc.components.flatMap((c) => c.bodies).filter((b) => b.createdBy === step);

/**
 * A model on the stand-in engine whose split body steps give `pieces.n` pieces: a step that lists another number of bodies is answered with
 * split_pieces_changed and the count, as the engine does; `pieces.miss` answers split_misses instead.
 */
function setup() {
  const pieces = { n: 2, miss: false };
  let listed = new Map<string, number>();
  const engine = fakeEngine({
    stepProblem: (step) => {
      if (step.type !== "splitBody") return null;
      if (pieces.miss) return { code: "split_misses", message: "The tools cut nothing (test).", refs: ["b1"] };
      const now = (listed.get(step.id) ?? 0) + 1;
      return now === pieces.n ? null : { code: "split_pieces_changed", message: "The piece count changed (test).", refs: [step.id], values: { pieces: pieces.n, listed: now } };
    },
  });
  const link: EngineLink = {
    ...engine.link,
    request: (command, options) => {
      if (command.type === "model.sync") {
        const doc = (command as unknown as { document: HalfCubeDocument }).document;
        listed = new Map(doc.timeline.filter((f) => f.type === "splitBody").map((f) => [f.id, madeBy(doc, f.id).length]));
      }
      return engine.link.request(command as never, options);
    },
  };
  const model = new HalfCubeModelImpl(link, createEmptyDocument({ rootName: "Teil", documentId: "doc-split" }), {
    names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
  });
  return { model, commands: model.commands, store: model.document, engine, pieces };
}

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("splitBody")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the step as a document value", () => {
  const record = (id: string, step = "f11"): Body => ({ id, name: `Körper ${id}`, createdBy: step, visible: true });

  it("lists one body per further piece, made by the step, and passes the document check", () => {
    const step = splitBodyFeature("f11", "Körper teilen1", { ...defaultDraft("b1"), tools: [yz] }, { component: "root" });
    expect(step).toMatchObject({ type: "splitBody", body: "b1", tools: [yz], extendTool: false, component: "root" });
    const doc = withSplitBody(twoBodies(), step, [record("b3"), record("b4")]);
    expect(madeBy(doc, "f11").map((b) => b.id)).toEqual(["b3", "b4"]);
    expect(stepProblems(doc, "splitBody")).toEqual([]);
    // Fewer pieces: the record that is no longer made leaves; the first keeps its name.
    const fewer = withSplitBody(doc, step, [record("b3")]);
    expect(madeBy(fewer, "f11").map((b) => b.id)).toEqual(["b3"]);
    expect(() => withSplitBody(twoBodies(), step, [record("b3", "f2")])).toThrow(/not made by the step/);
  });

  it("keeps what the dialog does not carry when it is an edit, and turns a step back into its draft", () => {
    const step = splitBodyFeature("f11", "S", { ...defaultDraft("b1"), tools: [{ kind: "body", body: "b2" }], extendTool: true }, { component: "c7", suppressed: true });
    expect(step).toMatchObject({ component: "c7", suppressed: true, extendTool: true });
    expect(draftOf(step)).toEqual({ body: "b1", tools: [{ kind: "body", body: "b2" }], extendTool: true, toolKind: "body" });
    expect(draftOf({ ...step, tools: [yz] }).toolKind).toBe("surface");
  });

  it("reads the piece count only from split_pieces_changed", () => {
    expect(piecesOf({ featureId: "f1", state: "error", cached: false, ms: 0, problem: { code: "split_pieces_changed", message: "", values: { pieces: 3 } } })).toBe(3);
    expect(piecesOf({ featureId: "f1", state: "error", cached: false, ms: 0, problem: { code: "split_misses", message: "", values: { pieces: 3 } } })).toBeNull();
    expect(piecesOf({ featureId: "f1", state: "ok", cached: false, ms: 0 })).toBeNull();
    expect(piecesOf(null)).toBeNull();
  });
});

describe("the commands", () => {
  it("create a split in two as one undo step: the first piece keeps the id, the second is a new body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string; pieces: string[] }>(await commands.run("splitBody.create", { body: "b1", tools: [yz] }));
    const doc = store.getSnapshot();
    expect(splits(doc)).toMatchObject([{ id: r.feature, body: "b1", tools: [yz], extendTool: false, name: "Körper teilen1" }]);
    const made = madeBy(doc, r.feature);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ name: "Körper3", visible: true });
    expect(r.pieces).toEqual(["b1", made[0]!.id]);
    expect(stepProblems(doc, "splitBody")).toEqual([]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("list as many bodies as the engine says there are pieces", async () => {
    const { commands, store, pieces } = setup();
    store.commit(twoBodies());
    pieces.n = 4;
    const r = okResult<{ feature: string; pieces: string[] }>(await commands.run("splitBody.create", { body: "b1", tools: [yz, xz], extendTool: true }));
    const made = madeBy(store.getSnapshot(), r.feature);
    expect(made.map((b) => b.name)).toEqual(["Körper3", "Körper4", "Körper5"]);
    expect(r.pieces).toHaveLength(4);
  });

  it("edit follows a new piece count, keeps the records it still needs and refuses to drop a body a later step uses", async () => {
    const { commands, store, pieces } = setup();
    store.commit(twoBodies());
    pieces.n = 3;
    const r = okResult<{ feature: string; pieces: string[] }>(await commands.run("splitBody.create", { body: "b1", tools: [yz, xz] }));
    const [, first, second] = r.pieces;
    // One more piece: the two records stay, a third follows.
    pieces.n = 4;
    okResult(await commands.run("splitBody.edit", { feature: r.feature, tools: [yz, xz, sideFace] }));
    let made = madeBy(store.getSnapshot(), r.feature);
    expect(made.slice(0, 2).map((b) => b.id)).toEqual([first, second]);
    expect(made).toHaveLength(3);
    const third = made[2]!.id;
    // A later step uses the third piece: an edit that gives three pieces again would end it, so it is refused and nothing changes.
    const scale: ScaleFeature = { id: "f30", type: "scale", name: "Skalieren1", component: "root", bodies: [third], point: { kind: "originPoint" }, factor: { value: 2 } };
    store.commit({ ...store.getSnapshot(), timeline: [...store.getSnapshot().timeline, scale] });
    const before = store.getSnapshot();
    pieces.n = 3;
    const refused = await commands.run("splitBody.edit", { feature: r.feature, tools: [yz, xz] });
    expect(refused).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(store.getSnapshot()).toBe(before);
    // Without the later use the edit goes through and the third record leaves.
    store.commit({ ...store.getSnapshot(), timeline: store.getSnapshot().timeline.filter((f) => f.id !== "f30") });
    okResult(await commands.run("splitBody.edit", { feature: r.feature, tools: [yz, xz] }));
    made = madeBy(store.getSnapshot(), r.feature);
    expect(made.map((b) => b.id)).toEqual([first, second]);
  });

  it("commit nothing when the tools cut nothing", async () => {
    const { commands, store, pieces } = setup();
    store.commit(twoBodies());
    pieces.miss = true;
    const before = store.getSnapshot();
    expect(await commands.run("splitBody.create", { body: "b1", tools: [yz] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "split_misses" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse tools and bodies that cannot be a split, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const run = (params: Record<string, unknown>) => commands.run("splitBody.create", { body: "b1", tools: [yz], ...params });
    expect(await run({ tools: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tools: [yz, yz] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await run({ tools: [{ kind: "body", body: "b1" }] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "selfBody" }] } } });
    expect(await run({ tools: [{ kind: "body", body: "b9" }] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await run({ tools: [{ kind: "curves", sketch: "f1", curves: ["l1"], project: "normal" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tools: [{ kind: "plane", plane: { kind: "originAxis", axis: "x" } }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ tools: [{ kind: "face", face: { body: "b2" } }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ body: "b9" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("are not available without a body, and edit says what is wrong with a step that is none", async () => {
    const empty = setup();
    expect(await empty.commands.run("splitBody.create", { body: "b1", tools: [yz] })).toMatchObject({ ok: false, error: { code: "unavailable" } });
    const { commands, store } = setup();
    store.commit(twoBodies());
    okResult(await commands.run("splitBody.create", { body: "b1", tools: [yz] }));
    expect(await commands.run("splitBody.edit", { feature: "f99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const s = setup();
    s.store.commit(twoBodies());
    const host = hostOf(s.model, { step: (n) => `Körper teilen${n}`, body: (n) => `Körper${n}` });
    const command = new SplitCommand(commandKind(host), "body", onCommitted ? { onCommitted } : {});
    return { ...s, command };
  }

  it("opens on the body row, moves to the tools, and commits once with as many bodies as there are pieces", async () => {
    const done: CommittedStep[] = [];
    const { command, store, pieces } = make((step) => done.push(step));
    pieces.n = 3;
    command.begin(defaultDraft());
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", active: "body", invalid: { kind: "incomplete", what: "body" } });
    await command.confirm();
    expect(splits(store.getSnapshot())).toHaveLength(0);
    command.update({ body: "b1" }, "tools");
    expect(command.getState()).toMatchObject({ active: "tools", invalid: { kind: "incomplete", what: "tools" } });
    command.update({ tools: [yz, xz] });
    expect(command.getState().invalid).toBeNull();
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    const doc = store.getSnapshot();
    expect(splits(doc)).toHaveLength(1);
    expect(madeBy(doc, splits(doc)[0]!.id)).toHaveLength(2);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("previews again only when the step changes: the kind of the next click is no change of the step", async () => {
    const { command, engine } = make();
    const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
    command.begin({ ...defaultDraft("b1"), tools: [yz] });
    await settle();
    const syncs = () => engine.sent.filter((t) => t === "model.sync").length;
    const before = syncs();
    command.update({ toolKind: "body" });
    await settle();
    expect(syncs()).toBe(before);
    command.update({ extendTool: true });
    await settle();
    expect(syncs()).toBe(before + 1);
    command.cancel();
  });

  it("cancel leaves the document as it was, and the menu entry of a lost tool clears the tools", () => {
    const { command, store } = make();
    command.begin({ ...defaultDraft("b1"), tools: [yz] });
    const before = store.getSnapshot();
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    const doc = withSplitBody(before, splitBodyFeature("f11", "S", { ...defaultDraft("b1"), tools: [sideFace] }, { component: "root" }), [{ id: "b3", name: "Körper3", createdBy: "f11", visible: true }]);
    store.commit(doc);
    command.edit("f11", { repick: true });
    expect(command.getState()).toMatchObject({ mode: "edit", active: "tools", draft: { body: "b1", tools: [] }, invalid: { kind: "incomplete", what: "tools" } });
    command.cancel();
  });
});
