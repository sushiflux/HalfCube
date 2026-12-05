// The command sketch.autoConstrain and the setting "set constraints automatically when finishing": the command runs the rules on the open
// sketch and has the editor check the proposals (one undo step); a sketch editor without propose answers "unavailable" and a refusal is
// the command's error; the workspace runs the same thing before it finishes a sketch when the setting is on, as a step of its own, and a
// failure of it never keeps the sketch open. The stand-in engine of these tests keeps every proposal (the real engine's drops are in
// tests/unit/model/auto-constrain-engine.test.ts).
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommandWorkspace } from "../../../app/src/commands/workspace.ts";
import type { SketchFeature } from "../../../app/src/document/types.ts";
import type { ConstraintProposal, ProposeOutcome, SketchEditor, SketchView } from "../../../app/src/model/editors.ts";
import { settingsStore } from "../../../app/src/prefs/settings-runtime.ts";
import { okResult, setup, undoDepth } from "./helpers.ts";

const sketchOf = (s: ReturnType<typeof setup>, id: string): SketchFeature["sketch"] => (s.store.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature).sketch;

/** A rectangle drawn free: four lines, every corner twice (two points at one place), the sides a little off the axes. */
async function freeRectangle(s: ReturnType<typeof setup>): Promise<string> {
  const { sketch } = okResult<{ sketch: string }>(await s.commands.run("sketch.create", { plane: "xy" }));
  const line = (a: [number, number], b: [number, number]) => s.commands.run("sketch.line.add", { start: { x: a[0], y: a[1] }, end: { x: b[0], y: b[1] } });
  okResult(await line([0, 0], [80, 0.1]));
  okResult(await line([80, 0.1], [80.01, 40]));
  okResult(await line([80.01, 40], [0, 40.02]));
  okResult(await line([0, 40.02], [0, 0]));
  return sketch;
}

describe("sketch.autoConstrain", () => {
  it("sets the constraints of a free rectangle as one undo step and says what it made", async () => {
    const s = setup();
    const sketch = await freeRectangle(s);
    const depth = undoDepth(s.store);
    const result = okResult<{ found: number; added: { constraints: string[] }; dropped: unknown[]; proposalsCut: boolean }>(await s.commands.run("sketch.autoConstrain"));
    // Four corners, then horizontal, vertical, horizontal, vertical; no perpendicular between a horizontal and a vertical side.
    expect(result.found).toBe(8);
    expect(result.added.constraints).toHaveLength(8);
    expect(result.dropped).toEqual([]);
    expect(result.proposalsCut).toBe(false);
    const kinds = sketchOf(s, sketch).constraints.map((c) => c.kind);
    expect(kinds).toEqual(["coincident", "coincident", "coincident", "coincident", "horizontal", "vertical", "horizontal", "vertical"]);
    expect(undoDepth(s.store)).toBe(depth + 1);
    // One undo takes all of it back.
    expect(s.store.undo()).toBe(true);
    expect(sketchOf(s, sketch).constraints).toEqual([]);
  });

  it("a second run finds nothing and makes no undo step", async () => {
    const s = setup();
    const sketch = await freeRectangle(s);
    okResult(await s.commands.run("sketch.autoConstrain"));
    const depth = undoDepth(s.store);
    const again = okResult<{ found: number; added: { constraints: string[] } }>(await s.commands.run("sketch.autoConstrain"));
    expect(again.found).toBe(0);
    expect(again.added.constraints).toEqual([]);
    expect(undoDepth(s.store)).toBe(depth);
    expect(sketchOf(s, sketch).constraints).toHaveLength(8);
  });

  it("answers unavailable without an open sketch", async () => {
    const s = setup();
    expect(s.commands.availability("sketch.autoConstrain")).toMatchObject({ available: false, reason: "no_open_sketch" });
  });
});

// ------------------------------------------------------------------------------------------------ a stand-in editor with a propose of its own

const view = (): SketchView =>
  ({
    sketchId: "f1",
    points: [{ id: "p1", x: 0, y: 0 }, { id: "p2", x: 50, y: 0.1 }],
    lines: [{ id: "l1", p1: "p1", p2: "p2", construction: false }],
    circles: [],
    arcs: [],
    ellipses: [],
    ellipseArcs: [],
    splines: [],
    conics: [],
    texts: [],
    patterns: [],
    constraints: [],
    dimensions: [],
  }) as unknown as SketchView;

function stub(propose?: (proposals: readonly ConstraintProposal[]) => Promise<ProposeOutcome>) {
  const calls: string[] = [];
  const editor = {
    sketchId: "f1",
    grouping: false,
    getView: view,
    subscribe: () => () => undefined,
    finish: () => {
      calls.push("finish");
      return Promise.resolve();
    },
    ...(propose
      ? {
          propose: (proposals: readonly ConstraintProposal[]) => {
            calls.push("propose");
            return propose(proposals);
          },
        }
      : {}),
  } as unknown as SketchEditor;
  return { editor, calls };
}

const kept = (proposals: readonly ConstraintProposal[]): Promise<ProposeOutcome> => Promise.resolve({ ok: true, added: proposals.map((_, i) => `k${i}`), dropped: [], proposalsCut: false });

describe("sketch.autoConstrain with an editor that checks proposals itself", () => {
  it("hands the editor the proposals in order and answers with what it kept, what it dropped and whether it was cut", async () => {
    const s = setup();
    const seen: ConstraintProposal[][] = [];
    const { editor } = stub((proposals) => {
      seen.push([...proposals]);
      return Promise.resolve({ ok: true, added: [], dropped: [{ kind: "horizontal", refs: ["l1"] }], proposalsCut: true });
    });
    s.commands.workspace.attachSketch(editor);
    const result = okResult<{ found: number; dropped: ConstraintProposal[]; proposalsCut: boolean }>(await s.commands.run("sketch.autoConstrain"));
    expect(seen).toEqual([[{ kind: "horizontal", refs: ["l1"] }]]);
    expect(result).toMatchObject({ found: 1, dropped: [{ kind: "horizontal", refs: ["l1"] }], proposalsCut: true });
  });

  it("does not bother the engine when no rule finds anything", async () => {
    const s = setup();
    const propose = vi.fn<typeof kept>(kept);
    const quiet = stub(propose);
    quiet.editor.getView = () => ({ ...view(), lines: [], points: [] });
    s.commands.workspace.attachSketch(quiet.editor);
    expect(okResult<{ found: number }>(await s.commands.run("sketch.autoConstrain")).found).toBe(0);
    expect(propose).not.toHaveBeenCalled();
  });

  it("an editor without propose (the stand-in of the unit tests) is answered as unavailable, naming the reason, and nothing crashes", async () => {
    const s = setup();
    s.commands.workspace.attachSketch(stub().editor);
    const answer = await s.commands.run("sketch.autoConstrain");
    expect(answer).toMatchObject({ ok: false, error: { code: "unavailable" } });
    expect(!answer.ok && answer.error.message).toMatch(/propose/);
  });

  it("a refusal of the editor is the command's error", async () => {
    const s = setup();
    s.commands.workspace.attachSketch(stub(() => Promise.resolve({ ok: false, reason: "engine", error: new Error("The engine ended unexpectedly.") })).editor);
    expect(await s.commands.run("sketch.autoConstrain")).toMatchObject({ ok: false, error: { code: "engine" } });
    s.commands.workspace.detachSketch();
    s.commands.workspace.attachSketch(stub(() => Promise.resolve({ ok: false, reason: "invalid", message: "No such reference." })).editor);
    expect(await s.commands.run("sketch.autoConstrain")).toMatchObject({ ok: false, error: { code: "invalid" } });
  });
});

describe("finishing a sketch with the setting", () => {
  afterEach(() => settingsStore.reset());

  it("runs the command first when the setting is on, and then finishes", async () => {
    const workspace = new CommandWorkspace(setup().store);
    const { editor, calls } = stub(kept);
    workspace.attachSketch(editor);
    workspace.provideAutoConstrainOnFinish(() => true);
    expect(await workspace.finishSketch()).toBe(editor);
    expect(calls).toEqual(["propose", "finish"]);
    expect(workspace.sketch).toBeNull();
  });

  it("tells the window how many constraints finishing set, only when there were some", async () => {
    const told: number[] = [];
    const workspace = new CommandWorkspace(setup().store);
    workspace.provideAutoConstrainNote((count) => told.push(count));
    workspace.provideAutoConstrainOnFinish(() => true);
    workspace.attachSketch(stub(kept).editor);
    await workspace.finishSketch();
    expect(told).toHaveLength(1);
    expect(told[0]).toBeGreaterThan(0);
    workspace.attachSketch(stub(() => Promise.resolve({ ok: true, added: [], dropped: [], proposalsCut: false } as ProposeOutcome)).editor);
    await workspace.finishSketch();
    expect(told).toHaveLength(1);
  });

  it("leaves the automatic step out with { auto: false } (the file flow replacing the document): no proposals, no status line, the sketch is finished", async () => {
    const told: number[] = [];
    const workspace = new CommandWorkspace(setup().store);
    const { editor, calls } = stub(kept);
    workspace.attachSketch(editor);
    workspace.provideAutoConstrainOnFinish(() => true);
    workspace.provideAutoConstrainNote((count) => told.push(count));
    expect(await workspace.finishSketch({ auto: false })).toBe(editor);
    expect(calls).toEqual(["finish"]);
    expect(told).toEqual([]);
    expect(workspace.sketch).toBeNull();
  });

  it("does nothing extra when the setting is off or nobody provides it", async () => {
    for (const provide of [(w: CommandWorkspace) => w.provideAutoConstrainOnFinish(() => false), () => undefined]) {
      const workspace = new CommandWorkspace(setup().store);
      const { editor, calls } = stub(kept);
      workspace.attachSketch(editor);
      provide(workspace);
      await workspace.finishSketch();
      expect(calls).toEqual(["finish"]);
    }
  });

  it("finishes anyway when the constraints cannot be set (a refusal, an exception, an editor without propose)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      for (const propose of [
        () => Promise.resolve({ ok: false, reason: "engine", error: new Error("gone") } as ProposeOutcome),
        () => Promise.reject(new Error("boom")),
        undefined,
      ]) {
        const workspace = new CommandWorkspace(setup().store);
        const { editor, calls } = stub(propose);
        workspace.attachSketch(editor);
        workspace.provideAutoConstrainOnFinish(() => true);
        await workspace.finishSketch();
        expect(calls.at(-1)).toBe("finish");
        expect(workspace.sketch).toBeNull();
      }
      expect(warn).toHaveBeenCalledTimes(3);
    } finally {
      warn.mockRestore();
    }
  });

  it("is wired to the setting of the settings dialog: off by default, on after the switch, read at every finish", async () => {
    const s = setup();
    okResult(await s.commands.run("sketch.create", { plane: "xy" }));
    const id = s.commands.workspace.sketch!.sketchId;
    okResult(await s.commands.run("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 50, y: 0.2 } }));
    okResult(await s.commands.run("sketch.finish"));
    expect(sketchOf(s, id).constraints).toEqual([]);

    settingsStore.set("sketchAutoOnFinish", "on");
    okResult(await s.commands.run("sketch.edit", { sketch: id }));
    okResult(await s.commands.run("sketch.finish"));
    expect(sketchOf(s, id).constraints.map((c) => c.kind)).toEqual(["horizontal"]);
    // The constraints are a step of their own: one undo takes exactly them back.
    expect(s.store.undo()).toBe(true);
    expect(sketchOf(s, id).constraints).toEqual([]);
    expect(sketchOf(s, id).lines).toHaveLength(1);
  });
});
