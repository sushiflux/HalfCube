// The combine step: its register entry, the picks of the dialog, the step as a document value, the document rules, the commands
// `combine.create` and `combine.edit`, the dialog command and the browser row of a body a combine used up. The bodies are only references: nothing
// here works out geometry (the engine side is in engine/tests/unit/features/combine_test.cpp).
import { describe, expect, it } from "vitest";
import { bodiesBefore } from "../../../app/src/document/extrude-input.ts";
import { stepProblems } from "../../../app/src/document/step-problems.ts";
import type { CombineFeature, HalfCubeDocument, RemoveFeature } from "../../../app/src/document/types.ts";
import { CombineCommand } from "../../../app/src/steps/combine/command.ts";
import { combineFeature, withCombine } from "../../../app/src/steps/combine/feature.ts";
import { fieldToFill, pickBody, seedOfSelection } from "../../../app/src/steps/combine/pick.ts";
import { endedBodyOf, invalidWords, isNotChosenYet, reasonOf } from "../../../app/src/steps/combine/messages.ts";
import { hostOf } from "../../../app/src/steps/combine/start.ts";
import { descriptorOf } from "../../../app/src/steps/registry.ts";
import { buildTree, fitTargetOfRow, rowMenuOf, type TreeText } from "../../../app/src/screens/main/tree-model.ts";
import { catalogues, makeState } from "../../../app/src/i18n/core.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";
import { okResult, setup, undoDepth } from "../commands/helpers.ts";

const last = (doc: HalfCubeDocument) => doc.timeline.at(-1)!;
const combines = (doc: HalfCubeDocument) => doc.timeline.filter((f): f is CombineFeature => f.type === "combine");

/** Three bodies made from the same sketch (b1 10 mm high, b2 5 mm, b3 3 mm): enough to name them, nothing is built here. */
function threeBodies(): HalfCubeDocument {
  const base = document(rectangle(3));
  const extra = (id: string, body: string, distance: number) => ({
    id,
    type: "extrude" as const,
    name: `Extrusion${id}`,
    component: "root",
    profile: { sketch: "f1", region: "l1,l2,l3,l4" },
    extent: "oneSide" as const,
    distance: mmQ(distance),
    operation: "newBody" as const,
    body,
  });
  return {
    ...base,
    components: [
      {
        id: "root",
        name: "Teil",
        bodies: [
          ...base.components[0]!.bodies,
          { id: "b2", name: "Körper2", createdBy: "f3", visible: true },
          { id: "b3", name: "Körper3", createdBy: "f4", visible: true },
        ],
      },
    ],
    timeline: [...base.timeline, extra("f3", "b2", 5), extra("f4", "b3", 3)],
  };
}

const step = (id: string, target: string, tools: string[], operation: CombineFeature["operation"] = "join", keepTools = false): CombineFeature => ({
  id,
  type: "combine",
  name: `Kombinieren${id}`,
  component: "root",
  target,
  tools,
  operation,
  keepTools,
});

describe("the register", () => {
  it("is in the menu of the group Ändern and has its commands", () => {
    const d = descriptorOf("combine")!;
    expect(d.toolbar).toMatchObject({ group: "modify", rank: 60, button: false, repeatable: true });
    expect(typeof d.defineCommands).toBe("function");
  });

  it("answers the body questions from its rules: changes the target, reads the tools, makes no body", () => {
    const d = descriptorOf("combine")!;
    const f = step("f5", "b1", ["b2", "b3"]);
    expect(d.makesBody?.(f)).toBe(false);
    expect(d.changesBodies?.(f)).toEqual(["b1"]);
    expect([...(d.affectedBodies?.(f) ?? [])].sort()).toEqual(["b1", "b2", "b3"]);
  });
});

describe("the picks of the dialog", () => {
  const offered = ["b1", "b2", "b3"];

  it("lets the lit field take the click: the target replaces the target, the tools take turns", () => {
    const first = pickBody({ target: null, tools: [], active: "target" }, "b1", offered);
    expect(first).toEqual({ kind: "changed", target: "b1", tools: [], active: "tools", what: "target" });
    const tool = pickBody({ target: "b1", tools: [], active: "tools" }, "b2", offered);
    expect(tool).toEqual({ kind: "changed", target: "b1", tools: ["b2"], active: "tools", what: "toolAdded" });
    const second = pickBody({ target: "b1", tools: ["b2"], active: "tools" }, "b3", offered);
    expect(second).toMatchObject({ tools: ["b2", "b3"], what: "toolAdded" });
    const out = pickBody({ target: "b1", tools: ["b2", "b3"], active: "tools" }, "b2", offered);
    expect(out).toMatchObject({ tools: ["b3"], what: "toolRemoved" });
  });

  it("takes a chosen target out with a second click, and a body that becomes the target out of the tools", () => {
    expect(pickBody({ target: "b1", tools: ["b2"], active: "target" }, "b1", offered)).toMatchObject({ target: null, active: "target", what: "targetCleared" });
    expect(pickBody({ target: "b1", tools: ["b2", "b3"], active: "target" }, "b2", offered)).toMatchObject({ target: "b2", tools: ["b3"], active: "tools", what: "target" });
  });

  it("refuses the target as a tool and a body the step cannot use here, and says which", () => {
    expect(pickBody({ target: "b1", tools: [], active: "tools" }, "b1", offered)).toEqual({ kind: "isTarget" });
    expect(pickBody({ target: null, tools: [], active: "target" }, "b9", offered)).toEqual({ kind: "notOffered" });
  });

  it("starts from a selection: the first body is the target, the others its tools, bodies of no use here are left out", () => {
    expect(seedOfSelection(["b2", "b1", "b3"], offered)).toEqual({ target: "b2", tools: ["b1", "b3"] });
    expect(seedOfSelection(["b2", "b2", "b9"], offered)).toEqual({ target: "b2", tools: [] });
    expect(seedOfSelection([], offered)).toEqual({ target: null, tools: [] });
    expect(fieldToFill(null)).toBe("target");
    expect(fieldToFill("b1")).toBe("tools");
  });
});

describe("the step as a document value", () => {
  it("stores the target, the tools in order, the operation and keepTools", () => {
    expect(combineFeature({ id: "f9", name: "K", target: "b1", tools: ["b3", "b2"], operation: "cut", keepTools: true }, { component: "root" })).toEqual({
      component: "root",
      id: "f9",
      type: "combine",
      name: "K",
      target: "b1",
      tools: ["b3", "b2"],
      operation: "cut",
      keepTools: true,
    });
  });

  it("is appended once and replaced in place afterwards, and adds no body record", () => {
    const doc = threeBodies();
    const added = withCombine(doc, combineFeature({ id: "f5", name: "K", target: "b1", tools: ["b2"], operation: "join", keepTools: false }, { component: "root" }));
    expect(last(added).id).toBe("f5");
    expect(added.components).toEqual(doc.components);
    const again = withCombine(added, combineFeature({ id: "f5", name: "K", target: "b1", tools: ["b2", "b3"], operation: "join", keepTools: false }, { component: "root" }));
    expect(combines(again)).toHaveLength(1);
    expect(combines(again)[0]!.tools).toEqual(["b2", "b3"]);
    expect(stepProblems(again, "combine")).toEqual([]);
  });

  it("is refused by the document check for the target as a tool, a body named twice and a body no earlier step makes", () => {
    const doc = threeBodies();
    const check = (f: CombineFeature) => stepProblems({ ...doc, timeline: [...doc.timeline, f] }, "combine").join(" ");
    expect(check(step("f5", "b1", ["b1"]))).toContain("is the target body");
    expect(check(step("f5", "b1", ["b2", "b2"]))).toContain("a second time");
    expect(check(step("f5", "b1", []))).toContain("at least 1");
    expect(check(step("f5", "b1", ["b9"]))).toContain("which no earlier step of the timeline creates");
    expect(check(step("f5", "b1", ["b2"]))).toBe("");
  });

  it("takes the tools out of the bodies a later step may use, unless they are kept", () => {
    const doc = threeBodies();
    const used = { ...doc, timeline: [...doc.timeline, step("f5", "b1", ["b2"])] };
    expect(bodiesBefore(used, null, null)).toEqual(["b1", "b3"]);
    expect(bodiesBefore(used, "f5", null)).toEqual(["b1", "b2", "b3"]);
    const kept = { ...doc, timeline: [...doc.timeline, step("f5", "b1", ["b2"], "join", true)] };
    expect(bodiesBefore(kept, null, null)).toEqual(["b1", "b2", "b3"]);
  });
});

describe("the words of the dialog", () => {
  const de = catalogues.de;
  const en = catalogues.en;
  const doc = threeBodies();
  const tde = makeState("de").t;
  const ten = makeState("en").t;

  it("says body_ended with the names of the body and the step, never their ids", () => {
    const withEnder = { ...doc, timeline: [...doc.timeline, step("f5", "b1", ["b2"])] };
    const problem = { code: "body_ended" as const, message: "english", refs: ["b2", "f5"] };
    expect(endedBodyOf(problem)).toEqual({ body: "b2", step: "f5" });
    const text = reasonOf(tde, problem, withEnder, true);
    expect(text).toContain("Körper2");
    expect(text).toContain("Kombinierenf5");
    expect(text).not.toMatch(/\bb2\b|\bf5\b/);
    expect(endedBodyOf({ code: "upstream_failed", refs: ["f3"] })).toBeNull();
  });

  it("has its own sentences for the four problems of a combine, in both languages, naming the body", () => {
    for (const code of ["join_disjoint", "join_adds_nothing", "cut_misses", "intersect_empty"] as const) {
      const problem = { code, message: "english", refs: ["b1"] };
      for (const t of [tde, ten]) {
        const text = reasonOf(t, problem, doc, false);
        expect(text).toContain("Körper1");
        expect(text).not.toContain("{refs}");
      }
    }
    // The dialog says "tool body"; the core texts (the notice of a failed step in the timeline) speak of "the new part", never of an extruded one.
    expect(reasonOf(tde, { code: "join_disjoint", message: "m", refs: ["b1"] }, doc, false)).toContain("Werkzeugkörper");
    for (const code of ["join_disjoint", "join_adds_nothing"]) {
      expect(tde(`model.problem.${code}` as never)).not.toMatch(/extrudiert/);
      expect(ten(`model.problem.${code}` as never)).not.toMatch(/extruded/);
    }
  });

  it("says why OK is off and keeps quiet about what is only not chosen yet", () => {
    const tr = tde;
    expect(invalidWords(tr, null, doc)).toBeNull();
    expect(invalidWords(tr, { kind: "noTarget" }, doc)).toBe("Wähle den Zielkörper.");
    expect(invalidWords(tr, { kind: "toolInUse", body: "b2", steps: ["f4"] }, doc)).toContain("Körper2");
    expect(isNotChosenYet({ kind: "noTools" })).toBe(true);
    expect(isNotChosenYet({ kind: "toolInUse", body: "b2", steps: ["f4"] })).toBe(false);
  });

  it("has the same keys in German and English", () => {
    const keys = (o: unknown, prefix = ""): string[] =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (typeof v === "object" && v !== null ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    const only = (language: typeof de) => keys((language.steps as Record<string, unknown>)["combine"]).sort();
    expect(only(en)).toEqual(only(de));
    expect(keys(de.commands.combine).sort()).toEqual(keys(en.commands.combine).sort());
    expect(de.main.tree.endedBy).toContain("{step}");
    expect(en.main.tree.endedBy).toContain("{step}");
    // A remove says "removed by", not "used up by": it takes a body out, no tool is used up.
    expect(de.main.tree.endedByRemoved).toBe("entfernt von {step}");
    expect(en.main.tree.endedByRemoved).toBe("removed by {step}");
  });
});

describe("the commands", () => {
  it("create a join as one undo step, the tools ending with it", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    const depth = undoDepth(store);
    const r = okResult<{ feature: string; target: string }>(await commands.run("combine.create", { target: "b1", tools: ["b2"] }));
    expect(last(store.getSnapshot())).toMatchObject({ id: r.feature, type: "combine", target: "b1", tools: ["b2"], operation: "join", keepTools: false, name: "Kombinieren1" });
    expect(r.target).toBe("b1");
    expect(undoDepth(store)).toBe(depth + 1);
    // No body record came or went.
    expect(store.getSnapshot().components).toEqual(threeBodies().components);
  });

  it("take the operation, the tools in order and keepTools as given", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    okResult(await commands.run("combine.create", { target: "b1", tools: ["b3", "b2"], operation: "cut", keepTools: true }));
    expect(last(store.getSnapshot())).toMatchObject({ target: "b1", tools: ["b3", "b2"], operation: "cut", keepTools: true });
    okResult(await commands.run("combine.create", { target: "b2", tools: ["b3"], operation: "intersect" }));
    expect(last(store.getSnapshot())).toMatchObject({ target: "b2", tools: ["b3"], operation: "intersect", keepTools: false });
  });

  it("refuse values and bodies that cannot be combined, and leave the document alone", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    const before = store.getSnapshot();
    const issue = (params: Record<string, unknown>, code: string) =>
      expect(commands.run("combine.create", params)).resolves.toMatchObject({ ok: false, error: { code: "invalid_params", details: { issues: [{ code }] } } });
    await issue({ target: "b1", tools: ["b1"] }, "isTarget");
    await issue({ target: "b1", tools: ["b2", "b2"] }, "duplicate");
    expect(await commands.run("combine.create", { target: "b1", tools: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("combine.create", { target: "b1", tools: ["b2"], operation: "newBody" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("combine.create", { target: "b9", tools: ["b2"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("combine.create", { target: "b1", tools: ["b9"] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse a body an earlier step used up, naming the body and that step", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    okResult(await commands.run("combine.create", { target: "b1", tools: ["b2"] }));
    const first = last(store.getSnapshot()).id;
    const before = store.getSnapshot();
    const answer = await commands.run("combine.create", { target: "b1", tools: ["b2"] });
    expect(answer).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "body_ended", id: "b2", step: first } } });
    expect(!answer.ok && answer.error.message).toContain(`"${first}"`);
    expect(await commands.run("combine.create", { target: "b2", tools: ["b3"] })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "body_ended", id: "b2" } } });
    expect(store.getSnapshot()).toBe(before);
    // A kept tool is still there for the next step.
    const kept = setup();
    kept.store.commit(threeBodies());
    okResult(await kept.commands.run("combine.create", { target: "b1", tools: ["b2"], keepTools: true }));
    okResult(await kept.commands.run("combine.create", { target: "b1", tools: ["b2"] }));
  });

  it("commit nothing when the engine refuses the step", async () => {
    const { commands, store } = setup({ stepProblem: (s) => (s.type === "combine" ? { code: "join_disjoint", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(threeBodies());
    const before = store.getSnapshot();
    expect(await commands.run("combine.create", { target: "b1", tools: ["b2"] })).toMatchObject({ ok: false, error: { code: "refused", details: { problem: { code: "join_disjoint" } } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("edit changes the values in place as one undo step, and refuse a step that is not a combine", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    const made = okResult<{ feature: string }>(await commands.run("combine.create", { target: "b1", tools: ["b2"] }));
    const depth = undoDepth(store);
    okResult(await commands.run("combine.edit", { feature: made.feature, tools: ["b2", "b3"], operation: "cut", keepTools: true }));
    const doc = store.getSnapshot();
    expect(combines(doc)).toHaveLength(1);
    expect(combines(doc)[0]).toMatchObject({ id: made.feature, target: "b1", tools: ["b2", "b3"], operation: "cut", keepTools: true });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("combine.edit", { feature: "f99", operation: "cut" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    // The step itself does not count its own tools as used up: it may name the body it ended.
    okResult(await commands.run("combine.edit", { feature: made.feature, tools: ["b2"], keepTools: false }));
  });

  it("refuse an edit that would use up a body a later step still uses", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    const first = okResult<{ feature: string }>(await commands.run("combine.create", { target: "b1", tools: ["b2"], keepTools: true }));
    okResult(await commands.run("combine.create", { target: "b3", tools: ["b2"], keepTools: true }));
    const before = store.getSnapshot();
    const answer = await commands.run("combine.edit", { feature: first.feature, keepTools: false });
    expect(answer).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(!answer.ok && answer.error.message).toContain("is used by");
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuse a new step at the rollback marker that would use up a body a step behind the marker still uses", async () => {
    const { commands, store } = setup();
    const doc = threeBodies();
    // f5 reads b2; the marker stands before it, so a new combine goes in front of f5.
    store.commit({ ...doc, timeline: [...doc.timeline, step("f5", "b3", ["b2"], "join", true)], rollbackBefore: "f5" });
    const before = store.getSnapshot();
    const answer = await commands.run("combine.create", { target: "b1", tools: ["b2"] });
    expect(answer).toMatchObject({ ok: false, error: { code: "invalid" } });
    expect(!answer.ok && answer.error.message).toContain("is used by");
    expect(store.getSnapshot()).toBe(before);
    // Kept tools do not end, so the same step is fine.
    okResult(await commands.run("combine.create", { target: "b1", tools: ["b2"], keepTools: true }));
  });

  it("take 20 random inputs and answer each with a step or a clean refusal, never a crash", async () => {
    const { commands, store } = setup();
    store.commit(threeBodies());
    let seed = 4242;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)]!;
    let made = 0;
    const codes: string[] = [];
    for (let i = 0; i < 20; i++) {
      const params: Record<string, unknown> = {
        target: pick(["b1", "b2", "b3", "b9", ""]),
        tools: pick([["b1"], ["b2"], ["b3"], ["b2", "b3"], ["b3", "b3"], [], ["b9"]]),
      };
      if (next() < 0.7) params.operation = pick(["join", "cut", "intersect", "newBody", "bogus"]);
      if (next() < 0.5) params.keepTools = pick([true, false, "yes"]);
      const answer = await commands.run("combine.create", params);
      made += answer.ok ? 1 : 0;
      codes.push(answer.ok ? "ok" : answer.error.code);
    }
    expect(codes.every((code) => code.length > 0)).toBe(true);
    expect(stepProblems(store.getSnapshot(), "combine")).toEqual([]);
    expect(combines(store.getSnapshot())).toHaveLength(made);
  });
});

describe("the dialog command", () => {
  function make(doc: HalfCubeDocument = threeBodies()) {
    const { model, store } = setup();
    store.commit(doc);
    const command = new CombineCommand(hostOf(model, { step: (n) => `Kombinieren${n}` }));
    return { command, store };
  }

  it("opens empty with the target field lit, cannot confirm until target and tools are chosen, and commits once", async () => {
    const { command, store } = make();
    command.begin();
    expect(command.getState()).toMatchObject({ phase: "dialog", mode: "create", target: null, tools: [], operation: "join", keepTools: false, active: "target", invalid: { kind: "noTarget" } });
    await command.confirm();
    expect(combines(store.getSnapshot())).toHaveLength(0);
    expect(command.pick("b1")).toMatchObject({ kind: "changed", what: "target" });
    expect(command.getState()).toMatchObject({ target: "b1", active: "tools", invalid: { kind: "noTools" } });
    await command.confirm();
    expect(combines(store.getSnapshot())).toHaveLength(0);
    expect(command.pick("b2")).toMatchObject({ what: "toolAdded" });
    expect(command.getState().invalid).toBeNull();
    const depth = undoDepth(store);
    await command.confirm();
    expect(command.getState().phase).toBe("idle");
    expect(combines(store.getSnapshot())).toMatchObject([{ name: "Kombinieren1", target: "b1", tools: ["b2"], operation: "join", keepTools: false }]);
    expect(undoDepth(store)).toBe(depth + 1);
  });

  it("starts from a selection, changes the operation and keepTools, and a body is never target and tool at once", async () => {
    const { command, store } = make();
    command.begin(seedOfSelection(["b1", "b2"], ["b1", "b2", "b3"]));
    expect(command.getState()).toMatchObject({ target: "b1", tools: ["b2"], active: "tools", invalid: null });
    command.setOperation("intersect");
    command.setKeepTools(true);
    // The target becomes b2: it leaves the tools; b1 is no tool either.
    command.setTarget("b2");
    expect(command.getState()).toMatchObject({ target: "b2", tools: [] });
    command.setTools(["b2", "b3"]);
    expect(command.getState().tools).toEqual(["b3"]);
    await command.confirm();
    expect(combines(store.getSnapshot())).toMatchObject([{ target: "b2", tools: ["b3"], operation: "intersect", keepTools: true }]);
  });

  it("refuses a click on the target while the tools are lit, and a body no earlier step makes", () => {
    const { command } = make();
    command.begin({ target: "b1" });
    expect(command.pick("b1")).toEqual({ kind: "isTarget" });
    expect(command.pick("b9")).toEqual({ kind: "notOffered" });
    expect(command.getState()).toMatchObject({ target: "b1", tools: [] });
    command.setActive("target");
    expect(command.pick("b1")).toMatchObject({ what: "targetCleared" });
    expect(command.getState()).toMatchObject({ target: null, active: "target" });
    command.cancel();
  });

  it("cancels without a change: no step, no undo step", () => {
    const { command, store } = make();
    const depth = undoDepth(store);
    const before = store.getSnapshot();
    command.begin({ target: "b1", tools: ["b2"] });
    command.setOperation("cut");
    command.cancel();
    expect(command.getState().phase).toBe("idle");
    expect(store.getSnapshot()).toBe(before);
    expect(undoDepth(store)).toBe(depth);
  });

  it("opens an existing step with its values and changes it in place", async () => {
    const { command, store } = make();
    command.begin({ target: "b1", tools: ["b2"] });
    await command.confirm();
    const id = last(store.getSnapshot()).id;
    command.edit(id);
    expect(command.getState()).toMatchObject({ mode: "edit", featureId: id, target: "b1", tools: ["b2"], operation: "join", keepTools: false, active: "tools" });
    // While the step is edited the bodies of earlier steps are offered again, the tool it used up included.
    expect(command.pick("b3")).toMatchObject({ what: "toolAdded" });
    command.setOperation("cut");
    await command.confirm();
    expect(combines(store.getSnapshot())).toMatchObject([{ id, tools: ["b2", "b3"], operation: "cut" }]);
  });

  it("refuses a tool a later step still uses when the step would use it up, and accepts it once the tools are kept", async () => {
    const { command, store } = make();
    command.begin({ target: "b1", tools: ["b2"], keepTools: true });
    await command.confirm();
    const first = last(store.getSnapshot()).id;
    command.begin({ target: "b3", tools: ["b2"], keepTools: true });
    await command.confirm();
    command.edit(first);
    command.setKeepTools(false);
    expect(command.getState().invalid).toMatchObject({ kind: "toolInUse", body: "b2" });
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    command.setKeepTools(true);
    expect(command.getState().invalid).toBeNull();
    command.cancel();
  });

  it("refuses a new step at the rollback marker that would use up a tool a step behind the marker still uses", async () => {
    const doc = threeBodies();
    const { command, store } = make({ ...doc, timeline: [...doc.timeline, step("f5", "b3", ["b2"], "join", true)], rollbackBefore: "f5" });
    command.begin({ target: "b1", tools: ["b2"] });
    // The new step goes in front of f5, so f5 would lose b2.
    expect(command.getState().invalid).toMatchObject({ kind: "toolInUse", body: "b2", steps: ["f5"] });
    const before = store.getSnapshot();
    await command.confirm();
    expect(command.getState().phase).toBe("dialog");
    expect(store.getSnapshot()).toBe(before);
    command.setKeepTools(true);
    expect(command.getState().invalid).toBeNull();
    command.cancel();
  });

  it("repick takes out what an earlier step used up and lights the field that is missing", async () => {
    const used: HalfCubeDocument = { ...threeBodies() };
    const { command, store } = make(used);
    command.begin({ target: "b1", tools: ["b2"] });
    await command.confirm();
    // A second combine that still names b2 (made by hand: the dialog would not offer it): its input is gone.
    const broken = { ...store.getSnapshot(), timeline: [...store.getSnapshot().timeline, step("f9", "b1", ["b2", "b3"])] };
    store.commit(broken);
    command.edit("f9", { repick: true });
    expect(command.getState()).toMatchObject({ target: "b1", tools: ["b3"], active: "tools" });
    command.cancel();
    command.edit("f9");
    expect(command.getState().tools).toEqual(["b2", "b3"]);
    command.repickTools();
    expect(command.getState().tools).toEqual(["b3"]);
    command.repickTarget();
    expect(command.getState()).toMatchObject({ target: null, active: "target" });
    command.cancel();
  });

  it("shows the failure of the engine's preview in the state, and keeps the values", async () => {
    const { model, store } = setup({ stepProblem: (s) => (s.type === "combine" ? { code: "cut_misses", message: "refused (test)", refs: ["b1"] } : null) });
    store.commit(threeBodies());
    const command = new CombineCommand(hostOf(model, { step: (n) => `Kombinieren${n}` }));
    command.begin({ target: "b1", tools: ["b2"], operation: "cut" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(command.getState().failure).toMatchObject({ kind: "preview", problem: { code: "cut_misses" } });
    await command.confirm();
    expect(command.getState()).toMatchObject({ phase: "dialog", failure: { kind: "rejected" }, target: "b1", tools: ["b2"] });
    expect(combines(store.getSnapshot())).toHaveLength(0);
    command.cancel();
  });
});

describe("the browser row of a body a combine used up", () => {
  const text: TreeText = { origin: "Ursprung", planes: { xy: "XY", xz: "XZ", yz: "YZ" }, axes: { x: "X", y: "Y", z: "Z" }, sketches: "Skizzen", bodies: "Körper" };
  const doc = (): HalfCubeDocument => ({ ...threeBodies(), timeline: [...threeBodies().timeline, step("f5", "b1", ["b2"])] });
  const okSteps = (d: HalfCubeDocument) => d.timeline.map((f) => ({ featureId: f.id, state: "ok" as const, cached: false, ms: 0 }));
  const expanded = new Set(["component:root", "folder:bodies"]);
  const bodyRows = (rows: ReturnType<typeof buildTree>) => rows.filter((r) => r.kind === "body");

  it("names the step that used the body up, as the engine reports it, and offers nothing that needs the body", () => {
    const d = doc();
    const rows = buildTree({ doc: d, steps: okSteps(d), endedBodies: [{ body: "b2", step: "f5" }], expanded, text });
    const ended = bodyRows(rows).find((r) => r.bodyId === "b2")!;
    expect(ended.endedBy).toEqual({ stepId: "f5", stepName: "Kombinierenf5", how: "usedUp" });
    expect(bodyRows(rows).filter((r) => r.endedBy)).toHaveLength(1);
    expect(rowMenuOf(ended)).toBeNull();
    expect(fitTargetOfRow(ended, d)).toBeNull();
    const live = bodyRows(rows).find((r) => r.bodyId === "b1")!;
    expect(live.endedBy).toBeUndefined();
    expect(rowMenuOf(live)).toBe("transparency");
    expect(fitTargetOfRow(live, d)).toEqual({ kind: "body", bodyId: "b1" });
  });

  it("shows a body as it was when the engine reports none ended (suppressed combine, kept tools)", () => {
    const d = doc();
    const rows = buildTree({ doc: d, steps: okSteps(d), expanded, text });
    expect(bodyRows(rows).every((r) => r.endedBy === undefined)).toBe(true);
    const gone = buildTree({ doc: d, steps: okSteps(d), endedBodies: [{ body: "b2", step: "f99" }], expanded, text });
    // A step the document does not have (a preview of a step not committed yet) is no name to show.
    expect(bodyRows(gone).every((r) => r.endedBy === undefined)).toBe(true);
  });

  it("is the same for a remove step", () => {
    const d = threeBodies();
    const remove: RemoveFeature = { id: "f5", type: "remove", name: "Entfernen1", component: "root", bodies: ["b3"] };
    const withRemove = { ...d, timeline: [...d.timeline, remove] };
    const rows = buildTree({ doc: withRemove, steps: okSteps(withRemove), endedBodies: [{ body: "b3", step: "f5" }], expanded, text });
    expect(bodyRows(rows).find((r) => r.bodyId === "b3")!.endedBy).toEqual({ stepId: "f5", stepName: "Entfernen1", how: "removed" });
  });
});
