// The commands of the selection sets and of isolating (E152): selectionSet.create, .rename, .replace, .delete, .select and view.isolate, view.endIsolation. Each edit
// is one undo step, a repeat changes nothing, the refusals say why, the view commands need the window's view state, and they run while a gesture holds the document.
import { describe, expect, it } from "vitest";
import type { ViewStateService } from "../../../app/src/commands/index.ts";
import { selectionSetsOf } from "../../../app/src/document/selection-sets.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const body = (id: string) => ({ kind: "body", body: id });

describe("selectionSet.create", () => {
  it("makes a set as one undo step, with a default name when none is given", async () => {
    const { commands, store } = setup();
    const base = undoDepth(store);
    const made = okResult<{ set: { id: string; name: string } }>(await commands.run("selectionSet.create", { members: [body("b1"), { kind: "face", body: "b1", name: "F2" }] }));
    expect(made.set).toMatchObject({ id: "w1", name: "Selection set 1" });
    expect(selectionSetsOf(store.getSnapshot())[0]!.members).toEqual([{ kind: "body", body: "b1" }, { kind: "face", body: "b1", face: "F2" }]);
    expect(undoDepth(store)).toBe(base + 1);
    store.undo();
    expect(selectionSetsOf(store.getSnapshot())).toHaveLength(0);
  });

  it("refuses an empty list, a missing field of a kind and a bad name, and changes nothing", async () => {
    const { commands, store } = setup();
    const before = store.getSnapshot();
    expect(await commands.run("selectionSet.create", { members: [] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("selectionSet.create", { members: [{ kind: "face", body: "b1" }] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("selectionSet.create", { name: "x".repeat(81), members: [body("b1")] })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(store.getSnapshot()).toBe(before);
  });

  it("answers busy while a gesture of the window has an undo group open", async () => {
    const { commands, store } = setup();
    const group = store.beginGroup();
    expect(await commands.run("selectionSet.create", { members: [body("b1")] })).toMatchObject({ ok: false, error: { code: "busy" } });
    group.close();
    expect(selectionSetsOf(store.getSnapshot())).toHaveLength(0);
  });
});

describe("selectionSet.rename, .replace and .delete", () => {
  it("rename and replace answer whether something changed and make a step only then", async () => {
    const { commands, store } = setup();
    const { set } = okResult<{ set: { id: string } }>(await commands.run("selectionSet.create", { name: "A", members: [body("b1")] }));
    const depth = undoDepth(store);
    expect(okResult(await commands.run("selectionSet.rename", { id: set.id, name: "B" }))).toMatchObject({ changed: true, set: { name: "B" } });
    expect(okResult(await commands.run("selectionSet.rename", { id: set.id, name: "B" }))).toMatchObject({ changed: false });
    expect(okResult(await commands.run("selectionSet.replace", { id: set.id, members: [body("b2")] }))).toMatchObject({ changed: true });
    expect(okResult(await commands.run("selectionSet.replace", { id: set.id, members: [body("b2")] }))).toMatchObject({ changed: false });
    expect(undoDepth(store)).toBe(depth + 2);
  });

  it("delete removes the set; every command answers not_found for an unknown id", async () => {
    const { commands, store } = setup();
    const { set } = okResult<{ set: { id: string } }>(await commands.run("selectionSet.create", { members: [body("b1")] }));
    expect(await commands.run("selectionSet.rename", { id: "w99", name: "X" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "w99" } } });
    expect(await commands.run("selectionSet.replace", { id: "w99", members: [body("b1")] })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(await commands.run("selectionSet.delete", { id: "w99" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(okResult(await commands.run("selectionSet.delete", { id: set.id }))).toMatchObject({ set: { id: set.id } });
    expect(selectionSetsOf(store.getSnapshot())).toHaveLength(0);
  });

  it("are listed as undoable edits with their parameters", () => {
    const { commands } = setup();
    const list = commands.list();
    expect(list.find((c) => c.id === "selectionSet.create")?.undo).toBe("group");
    expect(JSON.stringify(list.find((c) => c.id === "selectionSet.create")?.params)).toContain("members");
    expect(list.find((c) => c.id === "selectionSet.delete")?.undo).toBe("group");
  });
});

/** A stand-in for the window's view state: records what the commands ask for. */
function fakeView(): { service: ViewStateService; calls: string[] } {
  const calls: string[] = [];
  let current: { target: { kind: "body" | "sketch" | "component" | "set"; id: string }; label: string } | null = null;
  const service: ViewStateService = {
    isolation: () => current,
    isolate: (target) => {
      calls.push(`isolate ${target.kind}:${target.id}`);
      if (target.id === "zz") return { ok: false, reason: "not_found" };
      const changed = current?.target.id !== target.id;
      current = { target, label: target.id };
      return { ok: true, label: target.id, changed };
    },
    endIsolation: () => {
      calls.push("end");
      const was = current !== null;
      current = null;
      return was;
    },
    selectSet: (id) => (id === "w1" ? { ok: true, selected: 3, missing: 1 } : { ok: false, reason: "not_found" }),
  };
  return { service, calls };
}

describe("view.isolate, view.endIsolation and selectionSet.select", () => {
  it("are unavailable without the window's 3D view", async () => {
    const { commands } = setup();
    expect(await commands.run("view.isolate", { kind: "body", id: "b1" })).toMatchObject({ ok: false, error: { code: "unavailable", details: { reason: "needs_view" } } });
    expect(await commands.run("view.endIsolation", {})).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(await commands.run("selectionSet.select", { id: "w1" })).toMatchObject({ ok: false, error: { code: "unavailable" } });
  });

  it("isolate and end go through the view state and never make an undo step", async () => {
    const { commands, store } = setup();
    const view = fakeView();
    commands.workspace.provideViewState(view.service);
    const base = undoDepth(store);
    expect(okResult(await commands.run("view.isolate", { kind: "body", id: "b1" }))).toMatchObject({ label: "b1", changed: true });
    expect(okResult(await commands.run("view.isolate", { kind: "body", id: "b1" }))).toMatchObject({ changed: false });
    expect(await commands.run("view.isolate", { kind: "body", id: "zz" })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(okResult(await commands.run("view.endIsolation", {}))).toMatchObject({ ended: true });
    expect(okResult(await commands.run("view.endIsolation", {}))).toMatchObject({ ended: false });
    expect(undoDepth(store)).toBe(base);
    expect(view.calls[0]).toBe("isolate body:b1");
  });

  it("run while a gesture or a dialog holds the document, because they only change the view", async () => {
    const { commands, store } = setup();
    commands.workspace.provideViewState(fakeView().service);
    const group = store.beginGroup();
    expect(await commands.run("view.isolate", { kind: "component", id: "root" })).toMatchObject({ ok: true });
    expect(await commands.run("view.endIsolation", {})).toMatchObject({ ok: true });
    group.close();
  });

  it("selectionSet.select reports how much was selected and not_found for an unknown set", async () => {
    const { commands } = setup();
    commands.workspace.provideViewState(fakeView().service);
    expect(okResult(await commands.run("selectionSet.select", { id: "w1" }))).toEqual({ selected: 3, missing: 1 });
    expect(await commands.run("selectionSet.select", { id: "w9" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  it("refuse an unknown kind of target", async () => {
    const { commands } = setup();
    commands.workspace.provideViewState(fakeView().service);
    expect(await commands.run("view.isolate", { kind: "plane", id: "x" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });
});
