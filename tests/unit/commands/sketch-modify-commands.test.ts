// The generic command of a modification, sketch.<module word>.modify (defineModifyCommands, ModifyModule.command), and the offset dimension in the
// command that adds dimensions. The editor is a local stand-in with a modify() of its own (the shared stand-in of the tests knows no modifications).
import { describe, expect, it } from "vitest";
import { commandWord, defineModifyCommands } from "../../../app/src/commands/builtin-sketch.ts";
import { CommandRegistry, CommandWorkspace, param } from "../../../app/src/commands/index.ts";
import type { CurveCuts } from "../../../app/src/engine/generated/protocol.ts";
import type { CurveOpsOutcome, EditOutcome } from "../../../app/src/model/editors.ts";
import { defineModifyCommand, type ModifyModule } from "../../../app/src/model/sketch-modify.ts";
import { modifyIds, modifyModule } from "../../../app/src/model/sketch-modify-registry.ts";
import type { SketchEditor } from "../../../app/src/model/index.ts";
import { setup } from "./helpers.ts";

/** A modification that describes itself: a distance and an end to extend. */
const extendModule = (id = "extend"): ModifyModule =>
  ({
    id,
    step: "extend",
    apply: () => undefined,
    command: defineModifyCommand({
      params: param.object({ line: param.string({ minLength: 1 }), to: param.optional(param.string({ minLength: 1 })), distance: param.quantity("length", { sign: "positive" }) }),
      input: (p) => ({ line: p.line, ...(p.to !== undefined ? { to: p.to } : {}), distance: p.distance }) as never,
    }),
  }) as unknown as ModifyModule;

function bare() {
  const s = setup();
  const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
  return { ...s, registry };
}

/**
 * A local stand-in for the editor of an open sketch: the calls the commands make while it is attached, recorded, and a modify() that answers
 * what the test says (taken, by default).
 */
function stubEditor(opts: { modify?: () => Promise<EditOutcome>; curveOps?: () => Promise<CurveOpsOutcome<CurveCuts[]>> } = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record = (name: string) => (...args: unknown[]) => {
    calls.push({ name, args });
    return Promise.resolve({ ok: true } as EditOutcome);
  };
  const editor = {
    sketchId: "f1",
    getView: () => ({ points: [], lines: [], circles: [], dimensions: [] }),
    subscribe: () => () => undefined,
    grouping: false,
    addDimension: record("addDimension"),
    curveOps: (op: unknown) => {
      calls.push({ name: "curveOps", args: [op] });
      return (opts.curveOps ?? (() => Promise.resolve({ ok: true, value: [] } as CurveOpsOutcome<CurveCuts[]>)))();
    },
    modify: (id: string, input: unknown) => {
      calls.push({ name: "modify", args: [id, input] });
      return (opts.modify ?? (() => Promise.resolve({ ok: true } as EditOutcome)))();
    },
  } as unknown as SketchEditor;
  return { editor, calls };
}

describe("the generic command of a modification", () => {
  it("is defined as sketch.<module>.modify for a module with a command description, and only for those", () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule(), { id: "plain", step: "trim", apply: () => undefined } as unknown as ModifyModule]);
    expect(registry.has("sketch.extend.modify")).toBe(true);
    expect(registry.has("sketch.plain.modify")).toBe(false);
    const info = registry.list().find((c) => c.id === "sketch.extend.modify")!;
    expect(info).toMatchObject({ title: "commands.sketch.extend.modify", undo: "group" });
    expect(JSON.stringify(info.params)).toContain("distance");
  });

  it("turns a hyphen of the module id into a capital letter, like the shapes", () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule("pattern-edit")]);
    expect(registry.has("sketch.patternEdit.modify")).toBe(true);
    expect(registry.list().find((c) => c.id === "sketch.patternEdit.modify")!.title).toBe("commands.sketch.patternEdit.modify");
    expect(commandWord("pattern-edit")).toBe("patternEdit");
  });

  it("needs an open sketch, like every edit", async () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule()]);
    expect(registry.availability("sketch.extend.modify")).toMatchObject({ available: false, reason: "no_open_sketch" });
    expect(await registry.run("sketch.extend.modify", { line: "l1", distance: "5 mm" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("checks the parameters against the description, then hands the module its input through the editor", async () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule()]);
    const { editor, calls } = stubEditor({ modify: () => Promise.resolve({ ok: true }) });
    registry.workspace.attachSketch(editor);
    expect(await registry.run("sketch.extend.modify", { line: "l1" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await registry.run("sketch.extend.modify", { line: "l1", distance: -3 })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(calls).toEqual([]);
    expect(await registry.run("sketch.extend.modify", { line: "l1", to: "c1", distance: "5 mm" })).toMatchObject({ ok: true });
    expect(calls).toEqual([{ name: "modify", args: ["extend", { line: "l1", to: "c1", distance: { value: 5, unit: "mm" } }] }]);
  });

  it("answers the refusal of the editor, with its reason", async () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule()]);
    const { editor } = stubEditor({ modify: () => Promise.resolve({ ok: false, reason: "invalid", message: "Extended, this end meets no other curve.", code: "extendNoHit" }) });
    registry.workspace.attachSketch(editor);
    expect(await registry.run("sketch.extend.modify", { line: "l1", distance: "5 mm" })).toMatchObject({ ok: false });
  });

  it("is one undo step: the command's group is closed when it ends", async () => {
    const { registry, store } = bare();
    defineModifyCommands(registry, [extendModule()]);
    registry.workspace.attachSketch(stubEditor({ modify: () => Promise.resolve({ ok: true }) }).editor);
    await registry.run("sketch.extend.modify", { line: "l1", distance: "5 mm" });
    expect(store.grouping).toBe(false);
  });

  it("refuses a module whose command is defined twice", () => {
    const { registry } = bare();
    defineModifyCommands(registry, [extendModule()]);
    expect(() => defineModifyCommands(registry, [extendModule()])).toThrow(/"sketch.extend.modify" is defined twice/);
  });

  it("is built into the real registry for the modules of the folder under the camel case word of the id", () => {
    for (const id of modifyIds) {
      const { commands } = setup();
      expect([id, commands.has(`sketch.${commandWord(id)}.modify`)]).toEqual([id, modifyModule(id)!.command !== undefined]);
    }
  });
});

describe("the offset dimension in sketch.dimension.add", () => {
  it("is a kind of the command, a length greater than 0, and goes to the editor like any dimension", async () => {
    const s = setup();
    const { editor, calls } = stubEditor();
    s.commands.workspace.attachSketch(editor);
    const label = { x: 1, y: 2 };
    expect(await s.commands.run("sketch.dimension.add", { kind: "offset", refs: ["l1", "l2"], value: "3 mm", label })).toMatchObject({ ok: true });
    expect(calls.filter((c) => c.name === "addDimension").map((c) => c.args.slice(0, 4))).toEqual([["offset", ["l1", "l2"], { value: 3, unit: "mm" }, label]]);
    expect(await s.commands.run("sketch.dimension.add", { kind: "offset", refs: ["l1", "l2"], value: -3, label })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});

describe("sketch.curveCuts (the cuts a script needs for trim, extend and break)", () => {
  const cuts: CurveCuts[] = [
    { curve: "l1", cuts: [{ t: 0.25, x: 5, y: 0, with: "l2", kind: "cross" }], extensions: [{ end: "end", t: 1.5, x: 30, y: 0, with: "l3" }] },
    { curve: "l2", cuts: [{ t: 0.5, x: 5, y: 0, with: "l1", kind: "cross" }] },
  ];
  const opened = (opts: Parameters<typeof stubEditor>[0] = {}) => {
    const s = setup();
    const stub = stubEditor(opts);
    s.commands.workspace.attachSketch(stub.editor);
    return { ...s, ...stub };
  };

  it("is a command of the real registry with a title, no undo step of its own, and only for an open sketch", async () => {
    const { commands } = setup();
    const info = commands.list().find((c) => c.id === "sketch.curveCuts")!;
    expect(info).toMatchObject({ title: "commands.sketch.curveCuts", undo: "none", availability: { available: false, reason: "no_open_sketch" } });
    expect(await commands.run("sketch.curveCuts", {})).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("answers the cuts of every curve as the engine gives them, and asks for the cuts only", async () => {
    const { commands, calls, store } = opened({ curveOps: () => Promise.resolve({ ok: true, value: cuts }) });
    const before = store.getSnapshot();
    expect(await commands.run("sketch.curveCuts", {})).toEqual({ ok: true, result: { sketch: "f1", curves: cuts } });
    expect(calls).toEqual([{ name: "curveOps", args: [{ op: "cuts" }] }]);
    // Reading changes nothing and makes no undo step.
    expect(store.getSnapshot()).toBe(before);
    expect(store.canUndo).toBe(false);
  });

  it("answers the cuts of one curve, and says not_found for a curve that has none listed", async () => {
    const { commands } = opened({ curveOps: () => Promise.resolve({ ok: true, value: cuts }) });
    expect(await commands.run("sketch.curveCuts", { curve: "l2" })).toEqual({ ok: true, result: { sketch: "f1", curves: [cuts[1]] } });
    expect(await commands.run("sketch.curveCuts", { curve: "t1" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "t1" } } });
    expect(await commands.run("sketch.curveCuts", { curve: "" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("a problem of the engine is refused with the problem, a failure of the engine is an engine error", async () => {
    const problem = { code: "bad_document", message: "The sketch is not valid." } as never;
    const refused = opened({ curveOps: () => Promise.resolve({ ok: false, reason: "problem", problem }) });
    expect(await refused.commands.run("sketch.curveCuts", {})).toMatchObject({ ok: false, error: { code: "refused", details: { problem } } });
    const down = opened({ curveOps: () => Promise.resolve({ ok: false, reason: "engine", error: new Error("The engine stopped.") }) });
    expect(await down.commands.run("sketch.curveCuts", {})).toMatchObject({ ok: false, error: { code: "engine" } });
  });
});
