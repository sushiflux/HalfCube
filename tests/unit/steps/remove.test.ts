// The remove step and the two tools beside it: the register entry, the step as a document value, the document rules, the decision of
// "Löschen" (plain delete or "Entfernen"), the selection helpers, the commands remove.create / remove.edit / body.delete / model.recomputeAll, the
// dialog command, and the toolbar tools "Löschen" and "Alle berechnen". The engine's side of the kind is tested in engine/tests/unit/features/remove_test.cpp.
import { describe, expect, it, vi } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { bodiesBefore } from "../../../app/src/document/extrude-input.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { Feature, HalfCubeDocument, RemoveFeature } from "../../../app/src/document/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { toolViews } from "../../../app/src/screens/main/toolbar-registry.ts";
import type { ToolbarContext } from "../../../app/src/screens/main/toolbar-types.ts";
import { RemoveCommand } from "../../../app/src/steps/remove/command.ts";
import { planBodyDelete } from "../../../app/src/steps/remove/delete.ts";
import { removeFeature, removeStep, withRemove } from "../../../app/src/steps/remove/feature.ts";
import { bodiesOfSelection, wholeBodiesOfSelection } from "../../../app/src/steps/remove/selection.ts";
import { hostOf } from "../../../app/src/steps/remove/start.ts";
import { isRemoveStepUi, type RemoveStepUi } from "../../../app/src/steps/remove/tools.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import type { StepCommandUi } from "../../../app/src/steps/ui-types.ts";
import { fakeEngine, okResult, setup, undoDepth } from "../commands/helpers.ts";
import { twoBodies } from "../model/crash-fixture.ts";

const NAMES = { names: { sketch: (i: number) => `Skizze${i}`, extrude: (i: number) => `Extrusion${i}`, body: (i: number) => `Körper${i}` } };
const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const bodyIds = (doc: HalfCubeDocument) => doc.components.flatMap((c) => c.bodies.map((b) => b.id));

/** The cut of b2 out of b1: b2 ends with this step (combine without keepTools). */
const cut: Feature = { id: "f5", type: "combine", name: "Kombinieren1", component: "root", target: "b1", tools: ["b2"], operation: "cut", keepTools: false };

/** b1 (f2) and b2 (f4), and the cut f5 that uses both. */
function withCut(): HalfCubeDocument {
  const doc = twoBodies();
  return { ...doc, timeline: [...doc.timeline, cut] };
}

/** b1 and b3 are both made by f2, as a step that makes several bodies would (a split): the engine is not asked about this document. */
function severalBodies(): HalfCubeDocument {
  const doc = twoBodies();
  return { ...doc, components: [{ ...doc.components[0]!, bodies: [...doc.components[0]!.bodies, { id: "b3", name: "Körper3", createdBy: "f2", visible: true }] }] };
}

/** A step after the remove f5 that works on b2 (a join of the disc extruded once more); a remove that takes b2 before it would pull its base away. */
const laterUse: Feature = { id: "f6", type: "extrude", name: "Extrusion3", component: "root", profile: { sketch: "f3", region: "c1" }, extent: "oneSide", distance: { value: 3, unit: "mm" }, operation: "join", body: "b2" };

const removeOf = (id: string, bodies: string[], over: Partial<RemoveFeature> = {}): RemoveFeature => removeFeature({ id, name: `Entfernen-${id}`, bodies }, { component: "root", ...over });

describe("the register", () => {
  it("is in the group Ändern with its place and has its commands", () => {
    const d = descriptorOf("remove")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: 140, button: false });
    expect(typeof d.defineCommands).toBe("function");
  });

  it("is a step kind that makes no body and ends the bodies it names", () => {
    const doc = withRemove(twoBodies(), removeOf("f5", ["b1"]));
    expect(bodiesBefore(doc, null, null)).toEqual(["b2"]);
    expect(bodiesBefore(doc, "f5", null)).toEqual(["b1", "b2"]);
  });
});

describe("the step as a document value", () => {
  it("is made from its values and keeps what an edit passes on", () => {
    expect(removeFeature({ id: "f9", name: "Entfernen1", bodies: ["b1", "b2"] }, { component: "root" })).toEqual({ id: "f9", type: "remove", name: "Entfernen1", component: "root", bodies: ["b1", "b2"] });
    expect(removeOf("f9", ["b1"], { component: "c7", suppressed: true })).toMatchObject({ component: "c7", suppressed: true, bodies: ["b1"] });
  });

  it("goes to the end of the timeline when new, keeps its place when edited, and adds no body record", () => {
    const doc = twoBodies();
    const added = withRemove(doc, removeOf("f5", ["b1"]));
    expect(last(added).id).toBe("f5");
    expect(bodyIds(added)).toEqual(bodyIds(doc));
    const later = { ...added, timeline: [...added.timeline, { id: "f6", type: "sketch", name: "Skizze3", component: "root", visible: true, plane: { kind: "originPlane", plane: "xy" }, sketch: { points: [], lines: [], circles: [], constraints: [] } } as Feature] };
    const edited = withRemove(later, removeOf("f5", ["b2"]));
    expect(edited.timeline.map((f) => f.id)).toEqual(later.timeline.map((f) => f.id));
    expect(removeStep(edited, "f5")?.bodies).toEqual(["b2"]);
    expect(removeStep(edited, "f4")).toBeUndefined();
  });

  it("is checked by the document rules: no body, a body twice, an unknown body, a body that a later step makes", () => {
    const doc = twoBodies();
    expect(stepProblems(withRemove(doc, removeOf("f5", ["b1"])), "remove")).toEqual([]);
    expect(stepProblems(withRemove(doc, removeOf("f5", ["b1", "b2"])), "remove")).toEqual([]);
    expect(stepProblems(withRemove(doc, removeOf("f5", [])), "remove").join(" ")).toContain("at least 1");
    expect(stepProblems(withRemove(doc, removeOf("f5", ["b1", "b1"])), "remove").join(" ")).toContain("a second time");
    expect(stepProblems(withRemove(doc, removeOf("f5", ["b9"])), "remove").join(" ")).toContain("b9");
    // b2 is made by f4; a remove before f4 cannot take it.
    const early = { ...doc, timeline: [doc.timeline[0]!, doc.timeline[1]!, removeOf("f5", ["b2"]), doc.timeline[2]!, doc.timeline[3]!] };
    expect(stepProblems(early, "remove").join(" ")).toContain("no earlier step");
  });
});

describe("the decision of Löschen", () => {
  it("says nothing is chosen, or that a body is unknown", () => {
    expect(planBodyDelete(twoBodies(), [])).toEqual({ kind: "none" });
    expect(planBodyDelete(twoBodies(), ["b9"])).toEqual({ kind: "unknown", body: "b9" });
    expect(planBodyDelete(twoBodies(), ["b1", "b9"])).toEqual({ kind: "unknown", body: "b9" });
  });

  it("takes the creating step of each body, once, in the order of the choice, duplicates dropped", () => {
    expect(planBodyDelete(twoBodies(), ["b2"])).toEqual({ kind: "delete", bodies: ["b2"], steps: ["f4"] });
    expect(planBodyDelete(twoBodies(), ["b2", "b1", "b2"])).toEqual({ kind: "delete", bodies: ["b2", "b1"], steps: ["f4", "f2"] });
  });

  it("offers Entfernen when the creating step made bodies that are not all chosen", () => {
    expect(planBodyDelete(severalBodies(), ["b1"])).toEqual({ kind: "several", bodies: ["b1"], step: "f2", stepBodies: ["b1", "b3"] });
    // All the bodies of that step are chosen: Löschen takes exactly those.
    expect(planBodyDelete(severalBodies(), ["b3", "b1"])).toEqual({ kind: "delete", bodies: ["b3", "b1"], steps: ["f2"] });
    // One chosen body of a several-body step is enough to ask, whatever else is chosen.
    expect(planBodyDelete(severalBodies(), ["b2", "b1"])).toMatchObject({ kind: "several", step: "f2" });
  });
});

describe("the selection", () => {
  const doc = twoBodies();

  it("Entfernen opens with the body of every selected body, face, edge, corner and component, each once, in the order of the selection", () => {
    expect(
      bodiesOfSelection(
        [
          { kind: "face", bodyId: "b2", faceId: 1 },
          { kind: "body", bodyId: "b1" },
          { kind: "edge", bodyId: "b2", edgeId: 3 },
          { kind: "vertex", bodyId: "b1", vertexId: 0 },
          { kind: "plane", plane: "xy" },
          { kind: "sketch", sketchId: "f1", entityId: 1 },
        ],
        doc,
      ),
    ).toEqual(["b2", "b1"]);
    expect(bodiesOfSelection([{ kind: "component", componentId: "root" }], doc)).toEqual(["b1", "b2"]);
    expect(bodiesOfSelection([{ kind: "component", componentId: "nothing" }], doc)).toEqual([]);
    expect(bodiesOfSelection([], doc)).toEqual([]);
  });

  it("Löschen takes only whole selected bodies: a face is no body", () => {
    expect(wholeBodiesOfSelection([{ kind: "body", bodyId: "b2" }, { kind: "face", bodyId: "b1", faceId: 1 }, { kind: "body", bodyId: "b2" }, { kind: "body", bodyId: "b1" }])).toEqual(["b2", "b1"]);
    expect(wholeBodiesOfSelection([{ kind: "face", bodyId: "b1", faceId: 1 }])).toEqual([]);
  });
});

describe("the commands remove.create and remove.edit", () => {
  it("create a step that takes the bodies out, as one undo step, with its default name", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string }>(await commands.run("remove.create", { bodies: ["b1"] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "remove", bodies: ["b1"], component: "root" });
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", "b2"]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("refuse names that cannot be removed here, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(withCut());
    const before = store.getSnapshot();
    expect(await commands.run("remove.create", { bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("remove.create", { bodies: ["b1", "b1"] })).toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code: "duplicate" }] } } });
    expect(await commands.run("remove.create", { bodies: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    // b2 ended with the cut: it is not there at the end of the timeline any more.
    expect(await commands.run("remove.create", { bodies: ["b2"] })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "body_not_offered" } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "remove" ? { code: "body_ended", message: "The body is gone (test).", refs: ["b1", "f3"] } : null) });
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("remove.create", { bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "body_ended" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the bodies in place as one undo step, and refuse a step that is no remove", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const made = okResult<{ feature: string }>(await commands.run("remove.create", { bodies: ["b1"] }));
    const depth = undoDepth(store);
    okResult(await commands.run("remove.edit", { feature: made.feature, bodies: ["b2"] }));
    const doc = store.getSnapshot();
    expect(doc.timeline.filter((f) => f.type === "remove")).toHaveLength(1);
    expect(removeStep(doc, made.feature)?.bodies).toEqual(["b2"]);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("remove.edit", { feature: "f2", bodies: ["b1"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("remove.edit", { feature: "f99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuse a body that a step after the remove still uses", async () => {
    const { commands, store } = setup();
    // The remove f5 takes b1; the cut f6 after it reads b2 only. Editing the remove to take b2 would pull the base out from under f6.
    const base = twoBodies();
    store.commit({ ...base, timeline: [...base.timeline, removeOf("f5", ["b1"]), laterUse] });
    expect(await commands.run("remove.edit", { feature: "f5", bodies: ["b2"] })).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(removeStep(store.getSnapshot(), "f5")?.bodies).toEqual(["b1"]);
  });
});

describe("the command body.delete (Löschen)", () => {
  it("takes the creating step and everything that depends on it out as ONE undo step, and says what went", async () => {
    const { commands, store } = setup();
    store.commit(withCut());
    const depth = undoDepth(store);
    const r = okResult<{ bodies: string[]; deleted: string[]; requested: string[]; dependents: string[] }>(await commands.run("body.delete", { bodies: ["b2"] }));
    // The cut needs the step that made b2, so it goes too; the sketch of the disc stays.
    expect(r.bodies).toEqual(["b2"]);
    expect(r.requested).toEqual(["f4"]);
    expect(r.dependents).toEqual(["f5"]);
    expect(r.deleted).toEqual(["f4", "f5"]);
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3"]);
    expect(bodyIds(store.getSnapshot())).toEqual(["b1"]);
    expect(undoDepth(store)).toBe(depth + 1);
    // One undo brings all of it back.
    store.undo();
    expect(store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4", "f5"]);
    expect(bodyIds(store.getSnapshot())).toEqual(["b1", "b2"]);
  });

  it("deletes several chosen bodies with their steps together", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const r = okResult<{ deleted: string[] }>(await commands.run("body.delete", { bodies: ["b1", "b2"] }));
    expect(r.deleted).toEqual(["f2", "f4"]);
    expect(bodyIds(store.getSnapshot())).toEqual([]);
  });

  it("refuses a step that made several bodies when not all are named, and points to remove.create", async () => {
    const { commands, store } = setup();
    store.commit(severalBodies());
    const before = store.getSnapshot();
    const answer = await commands.run("body.delete", { bodies: ["b1"] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "step_makes_several_bodies", step: "f2", stepBodies: ["b1", "b3"], use: "remove.create" } } });
    expect(store.getSnapshot()).toBe(before);
    // Naming every body of the step deletes it.
    okResult(await commands.run("body.delete", { bodies: ["b1", "b3"] }));
    expect(store.getSnapshot().timeline.some((f) => f.id === "f2")).toBe(false);
  });

  it("refuses an unknown body and an empty list, and leaves the document alone", async () => {
    const { commands, store } = setup();
    store.commit(twoBodies());
    const before = store.getSnapshot();
    expect(await commands.run("body.delete", { bodies: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("body.delete", { bodies: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("is not available in a document without a body", async () => {
    const { commands } = setup();
    expect(commands.availability("body.delete")).toMatchObject({ available: false, reason: "no_body" });
  });
});

describe("the command model.recomputeAll (Alle berechnen)", () => {
  /** A model whose link keeps every command it is asked, to see that the engine is told to leave its cache out. */
  function recording(doc: HalfCubeDocument) {
    const engine = fakeEngine();
    const sent: CommandInput[] = [];
    const link: EngineLink = {
      ...engine.link,
      request: (command, options) => {
        sent.push(command);
        return engine.link.request(command as never, options);
      },
    };
    const model = new HalfCubeModelImpl(link, createEmptyDocument({ rootName: "Teil", documentId: "doc-recompute" }), NAMES);
    model.document.commit(doc);
    return { model, sent, commands: model.commands, store: model.document };
  }
  const syncs = (sent: CommandInput[]) => sent.filter((c) => c.type === "model.sync") as (CommandInput & { noCache?: boolean })[];

  it("sends the document with noCache, changes no document and makes no undo step, and sums the answer up", async () => {
    const { commands, store, sent } = recording(withCut());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const before = store.getSnapshot();
    const depth = undoDepth(store);
    const count = syncs(sent).length;
    const r = okResult<{ steps: number; built: number; failed: number; outcome: string }>(await commands.run("model.recomputeAll", {}));
    expect(r).toMatchObject({ steps: 5, built: 5, failed: 0, outcome: "ok" });
    const all = syncs(sent);
    expect(all.length).toBeGreaterThan(count);
    expect(all.at(-1)!.noCache).toBe(true);
    // The syncs before it were the normal ones.
    expect(all.slice(0, count).every((c) => c.noCache === undefined)).toBe(true);
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("counts a failed step in the answer", async () => {
    const engine = fakeEngine({ stepProblem: (s) => (s.id === "f4" ? { code: "kernel_failed", message: "refused (test)" } : null) });
    const model = new HalfCubeModelImpl(engine.link, createEmptyDocument({ rootName: "Teil", documentId: "doc-recompute-failed" }), NAMES);
    model.document.commit(twoBodies());
    const r = okResult<{ steps: number; built: number; failed: number; outcome: string }>(await model.commands.run("model.recomputeAll", {}));
    expect(r).toMatchObject({ steps: 4, built: 3, failed: 1, outcome: "error" });
  });

  it("answers with the engine's refusal when the engine does not answer, and is not available without a step", async () => {
    const engine = fakeEngine({ fail: new Map([["model.sync", new Error("The engine ended unexpectedly (test).")]]) });
    const model = new HalfCubeModelImpl(engine.link, createEmptyDocument({ rootName: "Teil", documentId: "doc-recompute-crash" }), NAMES);
    expect(model.commands.availability("model.recomputeAll")).toMatchObject({ available: false, reason: "no_step" });
    model.document.commit(twoBodies());
    expect(await model.commands.run("model.recomputeAll", {})).toMatchObject({ ok: false });
  });
});

describe("the dialog command", () => {
  function make(doc: HalfCubeDocument = twoBodies()) {
    const { model, store } = setup();
    store.commit(doc);
    const host = hostOf(model, { step: (n) => `Entfernen${n}` });
    const command = new RemoveCommand(host, {});
    return { command, store };
  }
  const removes = (store: ReturnType<typeof make>["store"]) => store.getSnapshot().timeline.filter((f): f is RemoveFeature => f.type === "remove");

  it("opens empty, cannot confirm until a body is chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", bodies: [], invalid: { kind: "noBodies" } });
    await command.confirm();
    expect(removes(store)).toHaveLength(0);
    expect(command.getState().phase).toBe("dialog");
    expect(command.toggleBody("b1")).toBe("added");
    expect(command.getState().invalid).toBeNull();
    expect(command.toggleBody("b2")).toBe("added");
    expect(command.toggleBody("b1")).toBe("removed");
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(removes(store)).toMatchObject([{ name: "Entfernen1", bodies: ["b2"] }]);
  });

  it("opens with the bodies of the selection and cancels without a trace", async () => {
    const { command, store } = make();
    const before = store.getSnapshot();
    command.begin(["b1", "b2"]);
    expect(command.getState()).toMatchObject({ bodies: ["b1", "b2"], invalid: null });
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
  });

  it("does not offer a body that a step after the remove uses, and does not offer one an earlier step already took", async () => {
    const base = twoBodies();
    const doc = { ...base, timeline: [...base.timeline, removeOf("f5", ["b1"]), laterUse] };
    const { command } = make(doc);
    command.edit("f5");
    expect(command.getState()).toMatchObject({ mode: "edit", bodies: ["b1"], invalid: null });
    command.setBodies(["b2"]);
    expect(command.getState().invalid).toMatchObject({ kind: "bodyInUse", body: "b2", steps: ["f6"] });
    command.setBodies(["b1", "b9"]);
    expect(command.getState().invalid).toMatchObject({ kind: "notOffered", body: "b9" });
    command.cancel();

    // A new step at the end: b1 is already out, so it is not offered again.
    const second = make({ ...base, timeline: [...base.timeline, removeOf("f5", ["b1"])] });
    second.command.begin(["b1"]);
    expect(second.command.getState().invalid).toMatchObject({ kind: "notOffered", body: "b1" });
  });

  it("edits an existing step in place as one commit", async () => {
    const base = twoBodies();
    const { command, store } = make({ ...base, timeline: [...base.timeline, removeOf("f5", ["b1"])] });
    command.edit("f5");
    command.setBodies(["b2"]);
    await command.confirm();
    expect(removes(store)).toMatchObject([{ id: "f5", bodies: ["b2"] }]);
    // A step that is not there is a mistake of the caller, not a dialog: it throws and the command stays idle.
    expect(() => command.edit("f9")).toThrow("no remove step");
    expect(command.getState().phase).toBe("idle");
  });
});

describe("the tools Löschen and Alle berechnen", () => {
  const remove = (over: Partial<RemoveStepUi> = {}): RemoveStepUi => ({
    type: "remove",
    active: false,
    isActive: () => false,
    unavailable: null,
    creating: false,
    start: vi.fn<() => void>(),
    edit: vi.fn<(featureId: string) => void>(),
    cancel: vi.fn<() => void>(),
    draft: null,
    editingId: null,
    editingName: null,
    overlay: null,
    deleteSelected: vi.fn<() => void>(),
    deleteUnavailable: null,
    recomputeAll: vi.fn<() => void>(),
    recomputeUnavailable: null,
    ...over,
  });
  /** A step command of the kind that has the dialog but not the two actions (a stand-in, or an older module). */
  const dialogOnly = (): StepCommandUi => ({ type: "remove", active: false, isActive: () => false, unavailable: null, creating: false, start: vi.fn<() => void>(), edit: vi.fn<(featureId: string) => void>(), cancel: vi.fn<() => void>(), draft: null, editingId: null, editingName: null, overlay: null });

  function context(list: StepCommandUi[]): ToolbarContext {
    return {
      t: german,
      engineReady: true,
      commands: { list, active: list.find((c) => c.active) ?? null },
      pickingPlane: false,
      onNewSketch: vi.fn<() => void>(),
      analysisMenuOpen: false,
      onAnalysisMenu: vi.fn<(anchor: DOMRect) => void>(),
    };
  }
  const tool = (id: string, list: StepCommandUi[]) => toolViews("body", context(list)).find((v) => v.id === id)!;

  it("sit in the group Ändern after Entfernen, as tools that the repeat key does not start", () => {
    for (const [id, rank] of [["delete", 150], ["recompute", 160]] as const) {
      expect(tool(id, [remove()])).toMatchObject({ group: "modify", rank, repeatable: false });
    }
  });

  it("run the actions of the remove command, and are disabled with their reason when it says so", () => {
    const ui = remove();
    const del = tool("delete", [ui]);
    expect(del.state.unavailable).toBeUndefined();
    del.state.run!(new Object() as DOMRect);
    expect(ui.deleteSelected).toHaveBeenCalledTimes(1);
    const rec = tool("recompute", [ui]);
    expect(rec.state.unavailable).toBeUndefined();
    rec.state.run!(new Object() as DOMRect);
    expect(ui.recomputeAll).toHaveBeenCalledTimes(1);

    const why = remove({ deleteUnavailable: "Das Dokument hat keinen Körper.", recomputeUnavailable: "Das Dokument hat keinen Schritt." });
    expect(tool("delete", [why]).state.unavailable).toBe("Das Dokument hat keinen Körper.");
    expect(tool("recompute", [why]).state.unavailable).toBe("Das Dokument hat keinen Schritt.");
  });

  it("wait while a dialog is open, and show 'later version' without the remove command", () => {
    const busy = remove({ active: true });
    expect(tool("delete", [busy]).state.unavailable).toBe(german("main.toolbar.commandRunning"));
    expect(tool("recompute", [busy]).state.unavailable).toBe(german("main.toolbar.commandRunning"));
    for (const list of [[], [dialogOnly()]]) {
      for (const id of ["delete", "recompute"]) {
        const v = tool(id, list);
        expect(v.state.unavailable).toBe(german("main.toolbar.notYet"));
        expect(v.state.run).toBeUndefined();
      }
    }
  });

  it("know the remove command by its two actions", () => {
    expect(isRemoveStepUi(remove())).toBe(true);
    expect(isRemoveStepUi(undefined)).toBe(false);
    expect(isRemoveStepUi(dialogOnly())).toBe(false);
  });
});
