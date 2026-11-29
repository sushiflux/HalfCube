// The commands on the analysis entries (analysis.add, .rename, .setSettings, .setTarget, .setVisible, .delete): parameters, answers, one undo
// step each, the rule "per body only one colouring entry shows", and what a refused edit leaves behind (nothing).
import { describe, expect, it } from "vitest";
import { analysesOf, MAX_ANALYSES } from "../../../app/src/document/index.ts";
import type { Analysis } from "../../../app/src/document/types.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

/** A document with the root component, one body b1 (in the component) and a sketch f1 with a circle. */
function withBody() {
  const s = setup();
  s.store.commit((d) => ({
    ...d,
    components: d.components.map((c) => ({ ...c, bodies: [{ id: "b1", name: "Body1", createdBy: "f2", visible: true }] })),
    timeline: [
      {
        id: "f1",
        type: "sketch",
        name: "Sketch1",
        component: "root",
        visible: true,
        plane: { kind: "originPlane", plane: "xy" },
        sketch: { points: [{ id: "p1", x: 0, y: 0 }], lines: [], circles: [{ id: "c1", center: "p1", radius: 10, construction: false }], constraints: [] },
      },
    ],
  }));
  return s;
}

const component = { kind: "component", component: "root" } as const;

describe("analysis.add", () => {
  it("makes an entry from the defaults of its kind, shown, named \"<kind> <n>\" by default, as one undo step", async () => {
    const { commands, store } = withBody();
    const before = undoDepth(store);
    const r = okResult<{ analysis: Analysis; hidden: string[] }>(await commands.run("analysis.add", { kind: "zebra", target: component }));
    expect(r.analysis).toMatchObject({ kind: "zebra", name: "zebra 1", visible: true, direction: "horizontal", spacing: 14, fixedTo: "environment", accuracy: "fine", showEdges: true, target: component });
    expect(r.hidden).toEqual([]);
    expect(undoDepth(store)).toBe(before + 1);
    expect(store.getSnapshot().analyses).toHaveLength(1);
    // The window gives the name in its language; a typed name and settings are taken as they are.
    const map = okResult<{ analysis: Analysis }>(await commands.run("analysis.add", { kind: "curvatureMap", name: "Krümmung 1", target: component, settings: { curvature: "gaussian", range: { mode: "manual", min: -0.02, max: 0.02 } } }));
    expect(map.analysis).toMatchObject({ name: "Krümmung 1", curvature: "gaussian", range: { mode: "manual", min: -0.02, max: 0.02 } });
  });

  it("makes a comb on a sketch or on edges, and answers a missing target field with invalid_params", async () => {
    const { commands } = withBody();
    const c = okResult<{ analysis: Analysis }>(await commands.run("analysis.add", { kind: "curvatureComb", target: { kind: "sketch", sketch: "f1" } }));
    expect(c.analysis).toMatchObject({ kind: "curvatureComb", teeth: 100, lengthScale: 20, envelope: true, side: "outside" });
    const e = okResult<{ analysis: Analysis }>(await commands.run("analysis.add", { kind: "curvatureComb", target: { kind: "edges", edges: [{ body: "b1", edge: "f2:start:c1" }] } }));
    expect(e.analysis.target.kind).toBe("edges");
    expect(await commands.run("analysis.add", { kind: "zebra", target: { kind: "component" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("analysis.add", { kind: "zebra", target: { kind: "faces" } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("refuses what does not fit the kind or the document, and commits nothing", async () => {
    const { commands, store } = withBody();
    const depth = undoDepth(store);
    // A comb target on a zebra, a component the document does not have, a setting of another kind, a spacing out of its limits.
    for (const params of [
      { kind: "zebra", target: { kind: "sketch", sketch: "f1" } },
      { kind: "zebra", target: { kind: "component", component: "nope" } },
      { kind: "zebra", target: component, settings: { teeth: 10 } },
      { kind: "zebra", target: component, settings: { spacing: 99 } },
    ]) {
      const answer = await commands.run("analysis.add", params);
      expect(answer.ok).toBe(false);
    }
    expect(undoDepth(store)).toBe(depth);
    expect(analysesOf(store.getSnapshot())).toEqual([]);
  });

  it("hides the zebra or map that a new one displaces on the same body, in the same undo step", async () => {
    const { commands, store } = withBody();
    const a = okResult<{ analysis: Analysis }>(await commands.run("analysis.add", { kind: "zebra", target: component }));
    const depth = undoDepth(store);
    const b = okResult<{ analysis: Analysis; hidden: string[] }>(await commands.run("analysis.add", { kind: "curvatureMap", target: component }));
    expect(b.hidden).toEqual([a.analysis.id]);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(analysesOf(store.getSnapshot()).map((x) => [x.name, x.visible])).toEqual([["zebra 1", false], ["curvatureMap 1", true]]);
    // One undo brings back the zebra's eye and removes the map.
    expect(store.undo()).toBe(true);
    expect(analysesOf(store.getSnapshot()).map((x) => [x.name, x.visible])).toEqual([["zebra 1", true]]);
  });

  it("refuses the 201st entry with the limit in the answer", async () => {
    const { commands, store } = withBody();
    for (let i = 0; i < MAX_ANALYSES; i++) okResult(await commands.run("analysis.add", { kind: "curvatureComb", target: { kind: "sketch", sketch: "f1" } }));
    expect(await commands.run("analysis.add", { kind: "curvatureComb", target: { kind: "sketch", sketch: "f1" } })).toMatchObject({ ok: false, error: { code: "refused", details: { reason: "too_many", limit: MAX_ANALYSES } } });
    expect(analysesOf(store.getSnapshot())).toHaveLength(MAX_ANALYSES);
  });
});


describe("the edits of an entry", () => {
  async function one(kind: "zebra" | "curvatureMap" = "zebra") {
    const s = withBody();
    const r = okResult<{ analysis: Analysis }>(await s.commands.run("analysis.add", { kind, target: component }));
    return { ...s, id: r.analysis.id };
  }

  it("rename trims the name, answers an empty or a too long one with invalid_params, and the same name is no undo step", async () => {
    const { commands, store, id } = await one();
    const depth = undoDepth(store);
    expect(okResult<{ changed: boolean; analysis: Analysis }>(await commands.run("analysis.rename", { id, name: "  Tür  " }))).toMatchObject({ changed: true, analysis: { name: "Tür" } });
    expect(okResult<{ changed: boolean }>(await commands.run("analysis.rename", { id, name: "Tür" })).changed).toBe(false);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("analysis.rename", { id, name: "   " })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("analysis.rename", { id: "a99", name: "x" })).toMatchObject({ ok: false, error: { code: "not_found", details: { id: "a99" } } });
  });

  it("setSettings changes only the named fields, a value that is stored already is no step, and a wrong one is refused", async () => {
    const { commands, store, id } = await one();
    const depth = undoDepth(store);
    expect(okResult<{ changed: boolean; analysis: Analysis }>(await commands.run("analysis.setSettings", { id, settings: { direction: "vertical", spacing: 20 } }))).toMatchObject({ changed: true, analysis: { direction: "vertical", spacing: 20, fixedTo: "environment" } });
    expect(okResult<{ changed: boolean }>(await commands.run("analysis.setSettings", { id, settings: { spacing: 20 } })).changed).toBe(false);
    expect(undoDepth(store)).toBe(depth + 1);
    expect(await commands.run("analysis.setSettings", { id, settings: { spacing: 5 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("analysis.setSettings", { id, settings: { teeth: 10 } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(analysesOf(store.getSnapshot())[0]).toMatchObject({ direction: "vertical", spacing: 20 });
  });

  it("a curvature map takes a range as a whole and refuses one that spans nothing", async () => {
    const { commands, id } = await one("curvatureMap");
    expect(okResult<{ analysis: Analysis }>(await commands.run("analysis.setSettings", { id, settings: { range: { mode: "manual", min: -0.5, max: 0.5 } } })).analysis).toMatchObject({ range: { mode: "manual", min: -0.5, max: 0.5 } });
    expect(await commands.run("analysis.setSettings", { id, settings: { range: { mode: "manual", min: 1, max: 1 } } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
    expect(await commands.run("analysis.setSettings", { id, settings: { curvature: "max", range: { mode: "manual", min: -0.5, max: -0.1 } } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("setTarget points the entry at another target of its kind and refuses a target of the other kind", async () => {
    const { commands, id } = await one();
    expect(okResult<{ analysis: Analysis }>(await commands.run("analysis.setTarget", { id, target: { kind: "allBodies" } })).analysis.target).toEqual({ kind: "allBodies" });
    expect(okResult<{ analysis: Analysis }>(await commands.run("analysis.setTarget", { id, target: { kind: "faces", faces: [{ body: "b1", face: "f2:end" }] } })).analysis.target.kind).toBe("faces");
    expect(await commands.run("analysis.setTarget", { id, target: { kind: "edges", edges: [{ body: "b1", edge: "e" }] } })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("setVisible is the eye: the state it has already is no step, and showing one hides the one it displaces", async () => {
    const { commands, store, id } = await one();
    const map = okResult<{ analysis: Analysis; hidden: string[] }>(await commands.run("analysis.add", { kind: "curvatureMap", target: component }));
    expect(map.hidden).toEqual([id]);
    const depth = undoDepth(store);
    expect(okResult<{ changed: boolean }>(await commands.run("analysis.setVisible", { id: map.analysis.id, visible: true })).changed).toBe(false);
    const shown = okResult<{ changed: boolean; hidden: string[] }>(await commands.run("analysis.setVisible", { id, visible: true }));
    expect(shown).toMatchObject({ changed: true, hidden: [map.analysis.id] });
    expect(undoDepth(store)).toBe(depth + 1);
    expect(analysesOf(store.getSnapshot()).map((a) => a.visible)).toEqual([true, false]);
  });

  it("delete removes the entry as one undo step and leaves a document without entries without the field", async () => {
    const { commands, store, id } = await one();
    expect(okResult<{ analysis: Analysis }>(await commands.run("analysis.delete", { id })).analysis.id).toBe(id);
    expect("analyses" in store.getSnapshot()).toBe(false);
    expect(await commands.run("analysis.delete", { id })).toMatchObject({ ok: false, error: { code: "not_found" } });
    expect(store.undo()).toBe(true);
    expect(analysesOf(store.getSnapshot())).toHaveLength(1);
  });

  it("every command is listed with its parameters and counts as one undo step", async () => {
    const { commands } = await one();
    const ids = commands.list().filter((c) => c.id.startsWith("analysis.")).map((c) => c.id).sort();
    expect(ids).toEqual(["analysis.add", "analysis.delete", "analysis.rename", "analysis.setSettings", "analysis.setTarget", "analysis.setVisible"]);
    for (const info of commands.list().filter((c) => c.id.startsWith("analysis."))) expect(info.undo).toBe("group");
  });
});
