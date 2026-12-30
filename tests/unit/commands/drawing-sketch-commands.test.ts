// The commands of the sketches on a sheet of a drawing, from beginning one to taking it away, with commands alone. Once with the stand-in engine, for everything around the
// sketch (one undo step, the workspaces, the files, what is locked meanwhile, the words of a refusal), and once with the real solver for a whole session.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import type { DrawingSheetSketch, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { besideSheetSketch } from "../../../app/src/screens/main/workspace-lock.ts";
import { drawingBase } from "../../fixtures/engine/drawing-cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";
import { refusal, step } from "./drawing-steps.ts";
import { fakeEngine, okResult, setup, undoDepth, type FakeEngineOptions } from "./helpers.ts";

const SHEET = { id: "z30", sheet: "z31" };
type Setup = Pick<ReturnType<typeof setup>, "commands" | "store">;

function withDrawing(options: FakeEngineOptions = {}, change: (doc: HalfCubeDocument) => HalfCubeDocument = (doc) => doc) {
  const s = setup(options);
  s.store.load(change(drawingBase()));
  s.commands.workspace.setMode("drawing");
  return s;
}
const sketches = (s: Setup): DrawingSheetSketch[] => s.store.getSnapshot().drawings![0]!.sheets[0]!.sketches ?? [];
const run = async <T = Record<string, unknown>>(s: Setup, id: string, params: object = {}): Promise<T> => okResult<T>(await s.commands.run(id, params));
const create = async (s: Setup): Promise<string> => (await run<{ sketch: string }>(s, "drawing.sketch.create", SHEET)).sketch;
const line = (s: Setup, y = 10) => run(s, "sketch.line.add", { start: { x: 10, y }, end: { x: 60, y } });
const errorOf = async (s: Setup, id: string, params: object = {}) => {
  const answer = await s.commands.run(id, params);
  if (answer.ok) throw new Error(`${id} was not refused`);
  return answer.error;
};
/** Why a command cannot run now, as its answer would say it. */
const blocked = (s: Setup, id: string) => {
  const a = s.commands.availability(id);
  if (a.available) throw new Error(`${id} is available`);
  return { id, code: "unavailable" as const, message: a.message, details: { reason: a.reason } };
};
const german: Translate = Object.assign(((key, params) => formatMessage(lookup(catalogues.de, key), params)) as Translate, { language: "de" as const });
const sheetWith = (doc: HalfCubeDocument, list: DrawingSheetSketch[]): HalfCubeDocument => ({
  ...doc,
  nextId: 1000,
  drawings: doc.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((sheet) => (sheet.id === SHEET.sheet ? { ...sheet, sketches: list } : sheet)) })),
});
const small = (n: number): DrawingSheetSketch => ({ id: `z${n}`, sketch: { points: [{ id: "p1", x: n, y: 1 }], lines: [], circles: [], constraints: [] } });

describe("a sketch on a sheet, with commands alone", () => {
  it("is begun, drawn, taken back step by step, finished as one step, opened again and deleted", async () => {
    const s = withDrawing(), before = s.store.getSnapshot(), ws = s.commands.workspace;
    const id = await create(s);
    expect(s.store.getSnapshot()).toBe(before);
    expect(ws.getState()).toMatchObject({ mode: "drawing", sketch: id, sheetSketch: { drawing: "z30", sheet: "z31", id }, canUndo: false, canRedo: false });
    // Its id is none of the timeline, so nobody takes it for a step.
    expect(before.timeline.map((f) => f.id)).not.toContain(id);
    await line(s);
    await line(s, 20);
    await run(s, "sketch.circle.add", { center: { x: 100, y: 50 }, diameter: "20 mm" });
    await run(s, "sketch.dimension.add", { kind: "distance", refs: [ws.sketch!.getView().lines[0]!.id], value: "50 mm" });
    expect(sketches(s)).toMatchObject([{ id, sketch: { lines: [{}, {}], circles: [{}] } }]);
    for (let i = 0; i < 3; i++) await run(s, "edit.undo");
    expect(sketches(s)[0]!.sketch).toMatchObject({ lines: [{}], circles: [] });
    await run(s, "edit.undo");
    expect(s.store.getSnapshot()).toBe(before);
    // Not beyond its beginning.
    expect((await errorOf(s, "edit.undo")).code).toBe("unavailable");
    await run(s, "edit.redo");
    await run(s, "edit.redo");
    expect(sketches(s)[0]!.sketch.lines).toHaveLength(2);
    expect(await run(s, "sketch.finish")).toEqual({ sketch: id });
    expect([ws.sketch, ws.getState().sheetSketch, s.store.grouping]).toEqual([null, undefined, false]);
    const drawn = s.store.getSnapshot();
    expect(documentProblems(drawn)).toEqual([]);
    expect([undoDepth(s.store), drawn.timeline, drawn.components]).toEqual([1, before.timeline, before.components]);

    expect(await run(s, "drawing.sketch.edit", { id: "z30", sketch: id })).toEqual({ sketch: id, sheet: "z31" });
    await run(s, "sketch.remove", { ids: [ws.sketch!.getView().lines[0]!.id] });
    await run(s, "sketch.finish");
    expect(sketches(s)[0]!.sketch.lines).toHaveLength(1);
    expect(undoDepth(s.store)).toBe(2);
    await step(s, "drawing.sketch.delete", { sketch: id });
    expect(s.store.getSnapshot().drawings![0]!.sheets[0]).not.toHaveProperty("sketches");
    for (let i = 0; i < 3; i++) await run(s, "edit.undo");
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("nothing drawn, everything taken back and everything removed leave nothing behind", async () => {
    const s = withDrawing(), before = s.store.getSnapshot();
    await create(s);
    await run(s, "sketch.finish");
    await create(s);
    await line(s);
    await run(s, "edit.undo");
    await run(s, "sketch.finish");
    expect([s.store.getSnapshot(), s.store.canUndo, s.store.grouping]).toEqual([before, false, false]);
    await create(s);
    await line(s);
    const view = s.commands.workspace.sketch!.getView();
    await run(s, "sketch.remove", { ids: [...view.lines, ...view.points].map((x) => x.id) });
    await run(s, "sketch.finish");
    expect(sketches(s)).toEqual([]);
  });

  it("sets how its lines look, a normal value is not stored, and the rest stays when it is edited", async () => {
    const s = withDrawing();
    const id = await create(s);
    await line(s);
    await run(s, "sketch.finish");
    await step(s, "drawing.sketch.set", { sketch: id, wide: true, dashed: true, showDimensions: true });
    expect(sketches(s)[0]).toMatchObject({ wide: true, dashed: true, showDimensions: true });
    await step(s, "drawing.sketch.set", { sketch: id, dashed: false });
    expect(sketches(s)[0]).not.toHaveProperty("dashed");
    const same = s.store.getSnapshot();
    await run(s, "drawing.sketch.set", { id: "z30", sketch: id, wide: true });
    expect(s.store.getSnapshot()).toBe(same);
    await run(s, "drawing.sketch.edit", { id: "z30", sketch: id });
    await line(s, 30);
    await run(s, "sketch.finish");
    expect(sketches(s)[0]).toMatchObject({ wide: true, showDimensions: true, sketch: { lines: [{}, {}] } });
  });

  it("keeps its place among the sketches of the sheet, also when it was empty in between", async () => {
    const s = withDrawing({}, (doc) => sheetWith(doc, [small(100), small(101), small(102)]));
    await run(s, "drawing.sketch.edit", { id: "z30", sketch: "z101" });
    await run(s, "sketch.remove", { ids: ["p1"] });
    expect(sketches(s).map((x) => x.id)).toEqual(["z100", "z102"]);
    await line(s);
    expect(sketches(s).map((x) => x.id)).toEqual(["z100", "z101", "z102"]);
    await run(s, "sketch.finish");
  });

  it("refuses a sheet that is full, a sketch that is not there, a view that cannot be measured and a sheet that is a parts list", async () => {
    const full = withDrawing({}, (doc) => sheetWith(doc, Array.from({ length: 20 }, (_, i) => small(100 + i))));
    expect(await refusal(full, "drawing.sketch.create", {})).toBe("tooManySketches");
    expect(commandErrorWords(german, await errorOf(full, "drawing.sketch.create", SHEET))).toBe("Höchstens 20 Skizzen auf einem Blatt. Lösche zuerst eine.");
    for (const id of ["drawing.sketch.edit", "drawing.sketch.set", "drawing.sketch.delete"]) expect(await refusal(full, id, { sketch: "z999" })).toBe("not_found");
    expect(await refusal(full, "drawing.sketch.create", { sheet: "z999" })).toBe("not_found");
    const doc = drawingBase(), view = doc.drawings![0]!.sheets[0]!.views[0]!.id;
    // Without its lines nobody knows where the edges of a view are, so nothing is opened on it.
    const tied = withDrawing({}, (d) => sheetWith(d, [{ ...small(100), view }]));
    for (const [id, params] of [["drawing.sketch.edit", { sketch: "z100" }], ["drawing.sketch.create", { view }]] as const) await errorOf(tied, id, { id: "z30", ...params });
    expect([tied.commands.workspace.sketch, tied.store.grouping]).toEqual([null, false]);
    expect(await refusal(tied, "drawing.sketch.create", { sheet: "z31", view: "z999" })).toBe("not_found");
    const listed = withDrawing({}, (d) => {
      const [first, ...others] = d.drawings!, { paper, landscape, title, notes } = first!.sheets[0]!;
      return { ...d, nextId: 1000, drawings: [{ ...first!, sheets: [...first!.sheets, { id: "z900", paper, landscape, title, notes, views: [], dimensions: [], list: true }] }, ...others] };
    });
    expect(await refusal(listed, "drawing.sketch.create", { sheet: "z900" })).toBe("notOnList");
  });

  it("the engine that does not answer leaves nothing open", async () => {
    const s = withDrawing({ crash: new Set(["sketch.solve"]) }, (doc) => sheetWith(doc, [small(100)]));
    const before = s.store.getSnapshot();
    expect((await errorOf(s, "drawing.sketch.edit", { id: "z30", sketch: "z100" })).code).toBe("engine");
    expect([s.commands.workspace.sketch, s.store.grouping, s.store.getSnapshot()]).toEqual([null, false, before]);
  });
});

describe("while a sketch on a sheet is open", () => {
  it("only its tools, undo, the files and what changes nothing can run, in every workspace", async () => {
    const s = withDrawing();
    for (const mode of ["drawing", "design"] as const) {
      s.commands.workspace.setMode(mode);
      await create(s);
      await line(s);
      const list = s.commands.list();
      const open = list.filter((c) => c.availability.available).map((c) => c.id);
      expect(open).toEqual(expect.arrayContaining(["sketch.line.add", "sketch.trim.modify", "sketch.dimension.set", "sketch.finish", "edit.undo"]));
      expect(open.filter((id) => besideSheetSketch(id) !== "allowed")).toEqual([]);
      // What may run beside the sketch makes no undo step in the document: that would become part of the sketch's.
      expect(list.filter((c) => besideSheetSketch(c.id) === "allowed" && !c.id.startsWith("sketch.") && c.undo === "group").map((c) => c.id)).toEqual([]);
      const known = new Set(list.map((c) => c.id));
      expect(["sketch.arc.add", "sketch.centerline.add", "sketch.point.add", "sketch.fillet.modify", "edit.redo", "document.save", "view.recall", "view.isolate", "selectionSet.select"].filter((id) => !known.has(id))).toEqual([]);
      await run(s, "sketch.finish");
    }
  });

  it("a tool it does not have says so, and what would change the document asks to finish it", async () => {
    const s = withDrawing();
    s.commands.workspace.setMode("design");
    await create(s);
    await line(s);
    const before = s.store.getSnapshot();
    for (const id of ["sketch.ellipse.add", "sketch.text.add", "sketch.move.modify", "sketch.project"]) {
      const refused = blocked(s, id);
      expect(refused).toMatchObject({ id, details: { reason: "not_on_sheet" } });
      expect(commandErrorWords(german, refused)).toBe("Dieses Werkzeug gibt es in einer Skizze auf dem Blatt nicht.");
    }
    for (const id of ["view.add", "drawing.sketch.create", "drawing.rename", "sketch.create", "body.rename", "parameter.add"]) {
      const refused = blocked(s, id);
      expect(refused).toMatchObject({ id, details: { reason: "sketch_open" } });
      expect(commandErrorWords(german, refused)).toBe("Erst die Skizze beenden");
    }
    expect(await errorOf(s, "drawing.rename", { id: "z30", name: "Zwei" })).toMatchObject({ code: "unavailable", details: { reason: "sketch_open" } });
    expect(s.store.getSnapshot()).toBe(before);
  });

  it("what a sheet cannot store is refused with the reason, and the sketch goes on", async () => {
    const s = withDrawing({}, (doc) => ({ ...doc, parameters: [{ id: "q1", name: "width", expression: "50 mm", value: { value: 50, unit: "mm" } } as never] }));
    await create(s);
    await line(s);
    const words = async (id: string, params: object) => commandErrorWords(german, await errorOf(s, id, params));
    const had = s.store.getSnapshot();
    expect(await words("sketch.line.add", { start: { x: 0, y: 0 }, end: { x: 2500, y: 0 } })).toMatch(/2500 mm.*2000 mm/);
    const refs = [s.commands.workspace.sketch!.getView().lines[0]!.id];
    // A parameter of the model has no name here, and a sum is a formula.
    expect((await errorOf(s, "sketch.dimension.add", { kind: "distance", refs, value: "width" })).code).toBe("invalid_params");
    expect(await words("sketch.dimension.add", { kind: "distance", refs, value: "20 mm + 30 mm" })).toBe("In einer Skizze auf dem Blatt gehen nur einfache Zahlen, keine Formeln. Gib das Ergebnis ein.");
    await run(s, "sketch.arc.add", { center: { x: 100, y: 50 }, start: { x: 110, y: 50 }, end: { x: 100, y: 60 } });
    expect(await words("sketch.dimension.add", { kind: "arcLength", refs: [s.commands.workspace.sketch!.getView().arcs[0]!.id], value: "20 mm" })).toMatch(/^Das geht in einer Skizze auf dem Blatt nicht\./);
    await run(s, "edit.undo");
    expect(sketches(s)).toEqual(had.drawings![0]!.sheets[0]!.sketches);
    for (let i = 0; i < 49; i++) await run(s, "sketch.rectangle.add", { corner1: { x: 10, y: 20 + i }, corner2: { x: 50, y: 20.5 + i } });
    const many = await words("sketch.rectangle.add", { corner1: { x: 10, y: 200 }, corner2: { x: 50, y: 210 } });
    expect(many).toMatch(/^Die Skizze hätte dann 40\d Punkte und Linien\. Auf einem Blatt sind es höchstens 400\./);
    await run(s, "sketch.finish");
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  });

  it("the document can be written at any time and is whole", async () => {
    const s = withDrawing();
    const id = await create(s);
    await line(s);
    const file = JSON.parse(serializeDocument(s.store.snapshotToWrite())) as HalfCubeDocument;
    expect(documentProblems(file)).toEqual([]);
    expect(file.drawings![0]!.sheets[0]!.sketches!.map((x) => x.id)).toEqual([id]);
    s.store.markSaved(s.store.getSnapshot());
    expect([s.store.isDirty, s.commands.workspace.sketch?.sketchId]).toEqual([false, id]);
  });

  it("leaving the workspace ends it as it is, and nothing drawn afterwards reaches the drawing", async () => {
    for (const mode of ["design", "animation"] as const) {
      const s = withDrawing(), before = s.store.getSnapshot(), ws = s.commands.workspace;
      await create(s);
      await line(s);
      const editor = ws.sketch!;
      expect(ws.setMode(mode)).toBe(true);
      expect([ws.mode, ws.sketch, s.store.grouping, sketches(s).length, undoDepth(s.store)]).toEqual([mode, null, false, 1, 1]);
      const left = s.store.getSnapshot();
      await editor.addLine({ x: 0, y: 0 }, { x: 5, y: 5 }).catch(() => undefined);
      expect(s.store.getSnapshot()).toBe(left);
      s.store.undo();
      expect(s.store.getSnapshot()).toBe(before);
    }
  });

  it("another document, and an undo of the document from outside, end it without writing into what is there now", async () => {
    for (const away of ["load", "undo"] as const) {
      const s = withDrawing();
      await run(s, "drawing.rename", { id: "z30", name: "Zwei" });
      await create(s);
      await line(s);
      const other = drawingBase();
      if (away === "load") s.store.load(other);
      else s.store.undo();
      const now = s.store.getSnapshot();
      expect([s.commands.workspace.sketch, s.store.grouping, sketches(s)]).toEqual([null, false, []]);
      await Promise.resolve();
      expect(s.store.getSnapshot()).toBe(now);
      // The next one works as ever.
      await create(s);
      await line(s);
      await run(s, "sketch.finish");
      expect(sketches(s)).toHaveLength(1);
    }
  });

  it("what something else changed in the document meanwhile stays when the sketch is taken back", async () => {
    const s = withDrawing();
    await create(s);
    await line(s);
    s.store.commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => ({ ...d, name: "Anders" })) }));
    await run(s, "edit.undo");
    expect([s.store.getSnapshot().drawings![0]!.name, sketches(s)]).toEqual(["Anders", []]);
    await run(s, "edit.redo");
    expect([s.store.getSnapshot().drawings![0]!.name, sketches(s).length]).toEqual(["Anders", 1]);
    await run(s, "sketch.finish");
    expect(undoDepth(s.store)).toBe(1);
  });

  it("two that are asked for at once: one is opened", async () => {
    const s = withDrawing();
    const [a, b] = await Promise.all([s.commands.run("drawing.sketch.create", SHEET), s.commands.run("drawing.sketch.create", SHEET)]);
    expect([a.ok, b.ok]).toEqual([true, false]);
    await run(s, "sketch.finish");
    expect(s.store.grouping).toBe(false);
  });

  it("the workspace that is left while the sketch is being opened gets none", async () => {
    const leave = { now: () => undefined as unknown };
    const s = withDrawing({ refuse: () => (leave.now(), null) }, (doc) => sheetWith(doc, [small(100)]));
    leave.now = () => s.commands.workspace.setMode("design");
    expect(await errorOf(s, "drawing.sketch.edit", { id: "z30", sketch: "z100" })).toMatchObject({ code: "busy", details: { drawing: "changed" } });
    expect([s.commands.workspace.sketch, s.store.grouping]).toEqual([null, false]);
  });

  it("a sketch of the timeline goes on as before: its undo is that of the document, and it blocks the drawing workspace", async () => {
    const s = setup(), ws = s.commands.workspace;
    await run(s, "sketch.create", { plane: "xy" });
    await line(s);
    expect([ws.sketchStore, ws.sheetSketch, ws.getState().sheetSketch, s.store.grouping]).toEqual([s.store, null, undefined, false]);
    expect(ws.setMode("drawing")).toBe(false);
    expect(ws.sketch).not.toBeNull();
    expect(s.commands.availability("sketch.ellipse.add").available).toBe(true);
    await run(s, "sketch.finish");
  });
});

describeUnless(skipUnlessNativeRelease, "a sketch on a sheet, with commands alone (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  }, 60_000);
  afterAll(async () => {
    await engine.client.stop();
  });

  it("a rectangle with a size, a rounded corner and a hole is drawn, changed, taken back, finished and deleted", async () => {
    const rest = fakeEngine().link, real = realLink(engine);
    // Only the solver is asked for real; the model of the document does not matter here.
    const link = { ...rest, request: ((command: { type: string }, options: never) => (command.type.startsWith("sketch.") ? real : rest).request(command as never, options)) as typeof rest.request };
    const model = new HalfCubeModelImpl(link, drawingBase(), { names: { sketch: (i) => `S${i}`, extrude: (i) => `E${i}`, body: (i) => `B${i}` } });
    const s = { commands: model.commands, store: model.document }, before = s.store.getSnapshot(), ws = s.commands.workspace;
    ws.setMode("drawing");
    const id = await create(s), now = (): SketchData => sketches(s)[0]!.sketch;
    const width = () => Math.max(...now().points.map((p) => p.x)) - Math.min(...now().points.map((p) => p.x));
    await run(s, "sketch.rectangle.add", { corner1: { x: 20, y: 20 }, corner2: { x: 90, y: 60 } });
    const [bottom, side] = now().lines;
    await run(s, "sketch.dimension.add", { kind: "distance", refs: [bottom!.id], value: "80 mm" });
    expect(width()).toBeCloseTo(80, 6);
    await run(s, "sketch.dimension.set", { dimension: now().constraints.find((c) => c.kind === "distance")!.id, value: "100 mm" });
    expect(width()).toBeCloseTo(100, 6);
    // A value that contradicts the sketch changes nothing.
    const sized = now();
    expect((await errorOf(s, "sketch.dimension.add", { kind: "distance", refs: [bottom!.id], value: "300 mm" })).code).toBe("refused");
    expect(now()).toBe(sized);
    await run(s, "sketch.fillet.modify", { a: bottom!.id, b: side!.id, radius: "8 mm" });
    expect(now().arcs).toHaveLength(1);
    await run(s, "sketch.circle.add", { center: { x: 40, y: 40 }, diameter: "12 mm" });
    const full = now();
    await run(s, "edit.undo");
    await run(s, "edit.undo");
    expect(now().arcs ?? []).toEqual([]);
    await run(s, "edit.redo");
    await run(s, "edit.redo");
    expect(now()).toEqual(full);
    await run(s, "sketch.finish");
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
    expect(undoDepth(s.store)).toBe(1);
    await run(s, "drawing.sketch.edit", { id: "z30", sketch: id });
    expect(ws.sketch!.getView().arcs).toHaveLength(1);
    await run(s, "sketch.finish");
    expect(undoDepth(s.store)).toBe(1);
    await step(s, "drawing.sketch.delete", { sketch: id });
    s.store.undo();
    s.store.undo();
    expect(s.store.getSnapshot()).toBe(before);
    expect(engine.schemaErrors).toEqual([]);
  });
});
