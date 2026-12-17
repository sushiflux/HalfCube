// The silhouette split step: its register entry, the step as a document value (faces or a whole body), the commands
// `splitSilhouette.create` and `splitSilhouette.edit`, and the dialog command. Nothing here works out geometry (the engine's side is
// engine/tests/unit/features/split_silhouette_test.cpp).
import { describe, expect, it } from "vitest";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { HalfCubeDocument, SplitSilhouetteFeature } from "../../../app/src/document/types.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { SplitCommand, type CommittedStep } from "../../../app/src/steps/split-common/command.ts";
import { splitSilhouetteFeature, withSplitSilhouette } from "../../../app/src/steps/splitSilhouette/feature.ts";
import { commandKind, defaultDraft, draftOf, hostOf, splitSilhouetteAdapter } from "../../../app/src/steps/splitSilhouette/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const side = { body: "b1", face: "f2:side:l1" } as const;
const top = { kind: "originPlane", plane: "xy" } as const;
const yAxis = { kind: "originAxis", axis: "y" } as const;

const twoBodies = (): HalfCubeDocument => KIND_SAMPLES.box();
const splits = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is SplitSilhouetteFeature => f.type === "splitSilhouette");

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("splitSilhouette")!;
    expect(d.toolbar).toMatchObject({ group: "modify", button: false });
    expect(typeof d.defineCommands).toBe("function");
  });
});

describe("the step as a document value", () => {
  it("stores the faces or the body by the scope, never both, and an edit that switches the scope drops the other", () => {
    const faces = splitSilhouetteFeature("f11", "Silhouette teilen1", { ...defaultDraft([side]), direction: top }, { component: "root" });
    expect(faces).toMatchObject({ type: "splitSilhouette", faces: [side], direction: top, component: "root" });
    expect(faces.body).toBeUndefined();
    const whole = splitSilhouetteFeature("f11", "S", { scope: "body", faces: [side], body: "b1", direction: yAxis }, { component: "root", faces: [side], suppressed: true });
    expect(whole).toMatchObject({ body: "b1", direction: yAxis, suppressed: true });
    expect(whole.faces).toBeUndefined();
    expect(stepProblems(withSplitSilhouette(twoBodies(), faces), "splitSilhouette")).toEqual([]);
    expect(stepProblems(withSplitSilhouette(twoBodies(), whole), "splitSilhouette")).toEqual([]);
    expect(draftOf(whole)).toEqual({ scope: "body", faces: [], body: "b1", direction: yAxis });
    expect(draftOf(faces)).toEqual({ scope: "faces", faces: [side], body: null, direction: top });
  });

  it("says what is missing first", () => {
    expect(splitSilhouetteAdapter.incomplete(defaultDraft())).toEqual({ kind: "incomplete", what: "faces" });
    expect(splitSilhouetteAdapter.incomplete({ ...defaultDraft(), scope: "body" })).toEqual({ kind: "incomplete", what: "body" });
    expect(splitSilhouetteAdapter.incomplete(defaultDraft([side]))).toEqual({ kind: "incomplete", what: "direction" });
    expect(splitSilhouetteAdapter.incomplete({ ...defaultDraft([side]), direction: top })).toBeNull();
  });
});

describe("the commands", () => {
  it("create a silhouette split of faces as one undo step, and of a whole body", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; body: string }>(await commands.run("splitSilhouette.create", { faces: [side], direction: top }));
    expect(splits(store.getSnapshot())).toMatchObject([{ id: r.feature, faces: [side], direction: top, name: "Silhouette teilen1" }]);
    expect(r.body).toBe("b1");
    expect(undoDepth(store)).toBe(depth + 1);
    const w = okResult<{ feature: string; body: string }>(await commands.run("splitSilhouette.create", { body: "b2", direction: yAxis }));
    expect(splits(store.getSnapshot())[1]).toMatchObject({ id: w.feature, body: "b2", direction: yAxis });
    expect(w.body).toBe("b2");
    // An edit to the whole body drops the faces.
    okResult(await commands.run("splitSilhouette.edit", { feature: r.feature, body: "b1" }));
    expect(splits(store.getSnapshot())[0]).toMatchObject({ body: "b1", direction: top });
    expect(splits(store.getSnapshot())[0]!.faces).toBeUndefined();
    expect(stepProblems(store.getSnapshot(), "splitSilhouette")).toEqual([]);
  });

  it("refuse what cannot be a silhouette split, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    const run = (params: Record<string, unknown>) => commands.run("splitSilhouette.create", { direction: top, ...params });
    expect(await run({ faces: [side], body: "b1" })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "notAllowed" }] } } });
    expect(await run({})).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "required" }] } } });
    expect(await run({ faces: [side], direction: { kind: "originPoint" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await run({ body: "b9" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("splitSilhouette.create", { faces: [side] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the faces have no silhouette from the direction", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "splitSilhouette" ? { code: "silhouette_none", message: "none (test)", refs: ["b1"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("splitSilhouette.create", { faces: [side], direction: top })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "silhouette_none" } } } });
    expect(store.getSnapshot()).toBe(before);
  });
});

describe("the dialog command", () => {
  function make(onCommitted?: (step: CommittedStep) => void) {
    const s = setup();
    s.store.commit(twoBodies());
    const command = new SplitCommand(commandKind(hostOf(s.model, { step: (n) => `Silhouette teilen${n}` })), "target", onCommitted ? { onCommitted } : {});
    return { ...s, command };
  }

  it("opens on the direction when faces were selected, switches to the whole body of those faces, and commits once", async () => {
    const done: CommittedStep[] = [];
    const { command, store } = make((step) => done.push(step));
    command.begin(defaultDraft([side]));
    expect(command.getState()).toMatchObject({ active: "direction", invalid: { kind: "incomplete", what: "direction" } });
    command.update({ direction: yAxis });
    command.update({ scope: "body", body: "b1" }, "target");
    expect(command.getState()).toMatchObject({ active: "target", invalid: null, draft: { scope: "body", body: "b1", faces: [side] } });
    await command.confirm();
    expect(splits(store.getSnapshot())).toMatchObject([{ body: "b1", direction: yAxis }]);
    expect(done).toMatchObject([{ bodyId: "b1", mode: "create" }]);
  });

  it("edit opens the step's values, and cancel changes nothing", () => {
    const { command, store } = make();
    store.commit(withSplitSilhouette(store.getSnapshot(), splitSilhouetteFeature("f11", "S", { ...defaultDraft([side]), direction: top }, { component: "root" })));
    const before = store.getSnapshot();
    command.edit("f11");
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: "f11", draft: { scope: "faces", faces: [side], direction: top }, invalid: null });
    command.update({ direction: yAxis });
    command.cancel();
    expect(store.getSnapshot()).toBe(before);
  });
});
