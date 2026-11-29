// The command registry itself: lookup, parameter checks, availability, error mapping, that run() never throws, that one
// command is one undo step, the order of runs, and the read-only list().
import { describe, expect, it } from "vitest";
import { CommandRegistry, CommandWorkspace, fail, param } from "../../../app/src/commands/index.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

/** A registry of its own on a real model, for commands the tests define. */
function bare() {
  const s = setup();
  const registry = new CommandRegistry({ model: s.model, store: s.store, workspace: new CommandWorkspace(s.store) });
  return { ...s, registry };
}

const rename = (name: string) => (d: ReturnType<ReturnType<typeof setup>["store"]["getSnapshot"]>) => ({
  ...d,
  components: d.components.map((c) => ({ ...c, name })),
});

describe("lookup and parameters", () => {
  it("answers unknown_command for an id nobody defined", async () => {
    const { commands } = setup();
    const r = await commands.run("sketch.teleport", {});
    expect(r).toMatchObject({ ok: false, error: { code: "unknown_command", details: { id: "sketch.teleport" } } });
    expect(commands.availability("sketch.teleport")).toMatchObject({ available: false, reason: "unknown_command" });
  });

  it("refuses parameters that do not match the schema, with the path of every problem", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    const r = await commands.run("sketch.create", { plane: "ab", colour: "red" });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error.code).toBe("invalid_params");
    const issues = (r.error.details as { issues: { path: string }[] }).issues.map((i) => i.path);
    expect(issues).toEqual(["colour", "plane"]);
    expect(store.getSnapshot()).toBe(before);
  });

  it("refuses a missing field, a non-object and an array as parameters", async () => {
    const { commands } = setup();
    expect(await commands.run("sketch.create", {})).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sketch.create", "xy")).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("sketch.create", ["xy"])).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("treats absent parameters as an empty object", async () => {
    const { commands } = setup();
    expect(await commands.run("document.setUnits")).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    await commands.run("parameter.add", { name: "Breite", value: "10" });
    expect((await commands.run("edit.undo")).ok).toBe(true);
  });
});

describe("availability", () => {
  it("answers unavailable with the reason and changes nothing", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    const r = await commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    expect(r).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "no_open_sketch" } } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("an availability check that throws makes the command unavailable, it never throws out of run", async () => {
    const { registry } = bare();
    registry.define({
      id: "test.brokenCheck",
      title: "t",
      params: param.object({}),
      available: () => {
        throw new Error("boom");
      },
      run: () => 1,
    });
    await expect(registry.run("test.brokenCheck")).resolves.toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "internal" } } });
  });
});

describe("errors", () => {
  it("maps a CommandFailure to its code, message and details", async () => {
    const { registry } = bare();
    registry.define({ id: "test.refuse", title: "t", params: param.object({}), run: () => fail("refused", "No.", { why: 1 }) });
    expect(await registry.run("test.refuse")).toEqual({ ok: false, error: { code: "refused", message: "test.refuse: No.", details: { why: 1 } } });
  });

  it("never throws: an unexpected exception or rejection becomes internal", async () => {
    const { registry } = bare();
    registry.define({
      id: "test.throw",
      title: "t",
      params: param.object({}),
      run: () => {
        throw new TypeError("x is undefined");
      },
    });
    registry.define({ id: "test.reject", title: "t", params: param.object({}), run: () => Promise.reject("plain text") });
    await expect(registry.run("test.throw")).resolves.toMatchObject({ ok: false, error: { code: "internal", details: { error: "x is undefined" } } });
    await expect(registry.run("test.reject")).resolves.toMatchObject({ ok: false, error: { code: "internal", details: { error: "plain text" } } });
    // The queue goes on after failures.
    registry.define({ id: "test.fine", title: "t", params: param.object({}), run: () => "ok" });
    expect(await registry.run("test.fine")).toEqual({ ok: true, result: "ok" });
  });

  it("refuses bad and duplicate ids when a command is defined", () => {
    const { registry } = bare();
    expect(() => registry.define({ id: "Sketch Line", title: "t", params: param.object({}), run: () => 0 })).toThrow(/camel case/);
    expect(() => registry.define({ id: "single", title: "t", params: param.object({}), run: () => 0 })).toThrow(/camel case/);
    registry.define({ id: "test.once", title: "t", params: param.object({}), run: () => 0 });
    expect(() => registry.define({ id: "test.once", title: "t", params: param.object({}), run: () => 0 })).toThrow(/twice/);
  });
});

describe("undo steps", () => {
  it("one command with several commits is one undo step", async () => {
    const { registry, store } = bare();
    registry.define({
      id: "test.threeCommits",
      title: "t",
      params: param.object({}),
      run: async (ctx) => {
        ctx.store.commit(rename("A"));
        await Promise.resolve();
        ctx.store.commit(rename("B"));
        ctx.store.commit(rename("C"));
      },
    });
    expect((await registry.run("test.threeCommits")).ok).toBe(true);
    expect(store.getSnapshot().components[0]!.name).toBe("C");
    expect(undoDepth(store)).toBe(1);
    expect(store.grouping).toBe(false);
  });

  it("the group is closed when the command fails", async () => {
    const { registry, store } = bare();
    registry.define({
      id: "test.commitThenFail",
      title: "t",
      params: param.object({}),
      run: (ctx) => {
        ctx.store.commit(rename("A"));
        throw new Error("late failure");
      },
    });
    expect((await registry.run("test.commitThenFail")).ok).toBe(false);
    expect(store.grouping).toBe(false);
  });

  it("never joins a group someone else opened: answers busy and changes nothing", async () => {
    const { commands, store } = setup();
    const group = store.beginGroup();
    const result = await commands.run("parameter.add", { name: "A", value: "1" });
    expect(result).toMatchObject({ ok: false, error: { code: "busy", details: { reason: "undo_group_open" } } });
    expect(store.getSnapshot().parameters).toEqual([]);
    expect(store.grouping).toBe(true); // the foreign group is left alone
    group.close();
    expect(undoDepth(store)).toBe(0);
    expect((await commands.run("parameter.add", { name: "A", value: "1" })).ok).toBe(true); // free again
  });

  it("commands without a group of their own are busy too while a group is open", async () => {
    const { commands, store } = setup();
    await commands.run("parameter.add", { name: "A", value: "1" });
    const group = store.beginGroup();
    expect(await commands.run("edit.undo")).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
  });

  it("while a command waits for the engine its group is open, so a gesture sees it and the next command waits its turn", async () => {
    const { registry, store } = bare();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    registry.define({
      id: "test.slow",
      title: "t",
      params: param.object({}),
      run: async (ctx) => {
        ctx.store.commit(rename("A"));
        await gate;
        ctx.store.commit(rename("B"));
      },
    });
    registry.define({ id: "test.quick", title: "t", params: param.object({}), run: (ctx) => ctx.store.commit(rename("Q")) });
    const slow = registry.run("test.slow");
    const quick = registry.run("test.quick");
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.grouping).toBe(true); // what a UI gesture checks before it begins a group of its own
    expect(() => store.beginGroup()).toThrow(/already open/);
    release();
    expect((await slow).ok).toBe(true);
    expect((await quick).ok).toBe(true); // queued, not busy: the earlier command closed its group first
    expect(store.grouping).toBe(false);
    expect(undoDepth(store)).toBe(2); // one step per command
  });

  it("a gesture's group opened between two commands is not joined by the second", async () => {
    const { registry, store } = bare();
    registry.define({ id: "test.rename", title: "t", params: param.object({}), run: (ctx) => ctx.store.commit(rename("R")) });
    const group = store.beginGroup();
    store.commit(rename("Gesture"));
    expect(await registry.run("test.rename")).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(store.getSnapshot().components[0]!.name).toBe("Gesture");
    expect(undoDepth(store)).toBe(1); // only the gesture's step
  });

  it("commands without a group of their own make no undo step (undo, redo)", async () => {
    const { commands, store } = setup();
    await commands.run("parameter.add", { name: "A", value: "1" });
    await commands.run("parameter.add", { name: "B", value: "2" });
    expect((await commands.run("edit.undo")).ok).toBe(true);
    expect(store.getSnapshot().parameters.map((p) => p.name)).toEqual(["A"]);
    expect(undoDepth(store)).toBe(1);
  });
});

describe("order", () => {
  it("runs commands one after another; availability is judged when a command's turn comes", async () => {
    const { commands } = setup();
    const create = commands.run("sketch.create", { plane: "xy" });
    const line = commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 10, y: 0 } });
    const second = commands.run("sketch.create", { plane: "xz" });
    expect((await create).ok).toBe(true);
    expect((await line).ok).toBe(true);
    expect(await second).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "sketch_open" } } });
  });
});

describe("list()", () => {
  it("lists every command sorted by id with its schema and availability", async () => {
    const { commands } = setup();
    const list = commands.list();
    const ids = list.map((c) => c.id);
    expect(ids).toEqual([...ids].sort());
    expect(ids).toEqual(
      expect.arrayContaining([
        "edit.undo",
        "edit.redo",
        "document.setUnits",
        "document.new",
        "document.open",
        "document.save",
        "document.saveAs",
        "parameter.add",
        "parameter.rename",
        "parameter.remove",
        "parameter.set",
        "sketch.create",
        "sketch.finish",
        "sketch.line.add",
        "sketch.rectangle.add",
        "sketch.circle.add",
        "sketch.constraint.add",
        "sketch.dimension.add",
        "sketch.dimension.set",
        "sketch.remove",
        "extrude.create",
        "extrude.edit",
      ]),
    );
    // Plain data: survives JSON unchanged (what MCP and the search will read).
    expect(JSON.parse(JSON.stringify(list))).toEqual(list);
    const line = list.find((c) => c.id === "sketch.line.add")!;
    expect(line.availability).toEqual({ available: false, reason: "no_open_sketch", message: expect.any(String) });
    expect(line.params).toMatchObject({ type: "object", required: ["start", "end"], additionalProperties: false });
    expect(list.find((c) => c.id === "edit.undo")!.undo).toBe("none");
    expect(Object.isFrozen(list[0])).toBe(true);

    okResult(await commands.run("sketch.create", { plane: "xy" }));
    expect(commands.list().find((c) => c.id === "sketch.line.add")!.availability).toEqual({ available: true });
  });
});
