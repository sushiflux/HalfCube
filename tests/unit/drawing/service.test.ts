// The drawing service (drawing/service.ts) on a stand-in engine: what it asks and when, what it keeps, how it cancels, and that every way of failing ends in a state.
import { describe, expect, it, vi } from "vitest";
import type { DrawingState } from "../../../app/src/drawing/service.ts";
import { MANY_EDGES } from "../../../app/src/drawing/service.ts";
import { okResult } from "../commands/helpers.ts";
import { commandError, crashError, drawingModel } from "./fake-drawing-engine.ts";

type Setup = ReturnType<typeof drawingModel>;

const phase = (s: Setup, wanted: DrawingState["phase"]) => vi.waitFor(() => expect(s.service.getState().phase).toBe(wanted), { timeout: 3000 });

/** A drawing of the stored model, not opened yet. */
async function withDrawing(change: (s: Setup) => void = () => {}) {
  const s = drawingModel("bracket");
  change(s);
  const { drawing } = okResult<{ drawing: { id: string } }>(await s.commands.run("drawing.create", {}));
  return { ...s, id: drawing.id };
}

const views = (s: Setup) => s.engine.requests.filter((r) => r.type === "drawing.views").map((r) => (r.command["views"] as unknown[]).length);
const sheetViews = (s: Setup) => s.store.getSnapshot().drawings![0]!.sheets[0]!.views.length;

describe("the open drawing", () => {
  it("asks for nothing before a drawing is open, then for places, facts and lines, and ends ready", async () => {
    const s = await withDrawing();
    expect(views(s)).toEqual([]);
    s.service.open(s.id);
    await phase(s, "ready");
    const state = s.service.getState();
    expect(state.scene?.pending).toBe(false);
    expect(state.problem).toBeNull();
    expect([...state.stale]).toEqual([]);
    expect(views(s).reduce((a, b) => a + b, 0)).toBe(sheetViews(s));
    expect(Math.max(...views(s))).toBeLessThanOrEqual(3);
  });

  it("calculates no line again for another scale, another text or a moved view", async () => {
    const s = await withDrawing();
    s.service.open(s.id);
    await phase(s, "ready");
    const before = s.engine.count("drawing.views");
    okResult(await s.commands.run("drawing.setScale", { id: s.id, scale: { paper: 1, model: 2 } }));
    okResult(await s.commands.run("drawing.setTitle", { id: s.id, title: "Winkel aus Stahl", notes: ["Kanten entgraten"] }));
    const view = s.store.getSnapshot().drawings![0]!.sheets[0]!.views[0]!;
    okResult(await s.commands.run("drawing.view.move", { id: s.id, view: view.id, place: { x: 120, y: 90 } }));
    await phase(s, "ready");
    expect(s.engine.count("drawing.views")).toBe(before);
    expect(s.service.getState().scene?.scale).toEqual({ paper: 1, model: 2 });
  });

  it("asks one view at a time when the shown bodies have very many edges", async () => {
    const s = await withDrawing((x) => (x.engine.control.edgesPerBody = MANY_EDGES + 1));
    // The model has to report the edges.
    s.store.load(s.store.getSnapshot());
    s.service.open(s.id);
    await phase(s, "ready");
    expect(views(s)).toHaveLength(sheetViews(s));
    expect(Math.max(...views(s))).toBe(1);
  });

  it("cancels what is asked as soon as the model is rebuilt, and asks again after it", async () => {
    const s = await withDrawing();
    s.engine.control.hold.add("drawing.views");
    s.service.open(s.id);
    await vi.waitFor(() => expect(s.engine.held.length).toBe(1));
    const asked = s.engine.held[0]!.id;
    s.engine.control.hold.add("model.sync");
    okResult(await s.commands.run("timeline.rename", { step: s.store.getSnapshot().timeline[0]!.id, name: "Grundriss" }));
    expect(s.engine.cancelled).toContain(asked);
    expect(s.service.getState().phase).toBe("waiting");
    s.engine.control.hold.clear();
    s.engine.release();
    await phase(s, "ready");
    expect(s.engine.count("drawing.views")).toBeGreaterThan(1);
  });

  it("keeps the last sheet, marked as old, while the lines of a changed part are calculated", async () => {
    const s = await withDrawing();
    s.service.open(s.id);
    await phase(s, "ready");
    const marks = s.service.getState().scene!.marks.length;
    s.engine.control.version = "-changed";
    s.engine.control.hold.add("drawing.views");
    okResult(await s.commands.run("timeline.rename", { step: s.store.getSnapshot().timeline[0]!.id, name: "Grundriss" }));
    await vi.waitFor(() => expect(s.engine.held.length).toBe(1));
    const state = s.service.getState();
    expect(state.phase).toBe("calculating");
    expect(state.stale.size).toBe(sheetViews(s));
    expect(state.scene!.marks.length).toBeGreaterThan(marks / 2);
    s.engine.control.hold.clear();
    s.engine.release();
    await phase(s, "ready");
    expect([...s.service.getState().stale]).toEqual([]);
  });

  it("ends a crash of the engine as a problem, repeats nothing by itself, and asks again when told", async () => {
    const s = await withDrawing();
    s.engine.control.fail.set("drawing.views", crashError);
    s.service.open(s.id);
    await phase(s, "failed");
    expect(s.service.getState().problem?.code).toBe("engine_crashed");
    const asked = s.engine.count("drawing.views");
    s.engine.restart();
    await new Promise((r) => setTimeout(r, 20));
    expect(s.engine.count("drawing.views")).toBe(asked);
    s.engine.control.fail.clear();
    s.service.retry();
    await phase(s, "ready");
  });

  it.each([
    ["unsupported_command", "unsupported"],
    ["answer_too_large", "too_large"],
    ["kernel_failed", "engine_error"],
  ])("ends %s as a problem, and the sheet says which views it has no lines for", async (code, problem) => {
    const s = await withDrawing();
    s.engine.control.fail.set("drawing.views", () => commandError(code));
    s.service.open(s.id);
    await phase(s, "failed");
    const state = s.service.getState();
    expect(state.problem?.code).toBe(problem);
    expect(state.scene?.pending).toBe(false);
    expect(state.scene?.warnings.filter((w) => w.kind === "viewEmpty")).toHaveLength(sheetViews(s));
  });

  it("tries a group of views that is too large view by view before it gives them up", async () => {
    const s = await withDrawing();
    s.engine.control.fail.set("drawing.views", () => commandError("answer_too_large"));
    s.service.open(s.id);
    await phase(s, "failed");
    expect(views(s).filter((n) => n === 1)).toHaveLength(sheetViews(s));
  });

  it("stops on cancel and says so", async () => {
    const s = await withDrawing();
    s.engine.control.hold.add("drawing.views");
    s.service.open(s.id);
    await vi.waitFor(() => expect(s.engine.held.length).toBe(1));
    const asked = s.engine.held[0]!.id;
    s.service.cancel();
    expect(s.engine.cancelled).toContain(asked);
    expect(s.service.getState().problem?.code).toBe("cancelled");
    expect(s.service.getState().phase).toBe("failed");
    s.engine.control.hold.clear();
    s.service.retry();
    await phase(s, "ready");
  });

  it("closes with the drawing, comes back with a redo, and is closed by another document", async () => {
    const s = await withDrawing();
    s.service.open(s.id);
    await phase(s, "ready");
    okResult(await s.commands.run("edit.undo", {}));
    expect(s.service.getState()).toMatchObject({ drawing: s.id, phase: "closed", scene: null });
    okResult(await s.commands.run("edit.redo", {}));
    await phase(s, "ready");
    s.service.open(null);
    expect(s.service.getState()).toMatchObject({ drawing: null, phase: "closed" });
    s.service.open(s.id);
    await phase(s, "ready");
    s.store.load(s.engine.stored.document);
    expect(s.service.getState()).toMatchObject({ drawing: null, phase: "closed" });
  });
});
