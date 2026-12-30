// A sketch on a sheet with the real solver: the editor of the timeline works on a document of its own, and the drawing follows change by change. Undo, saving and ending
// leave exactly the steps the user expects; every tool a sheet has leaves a sketch the sheet can store; the model stays as it was.
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { projectedOfRefs } from "../../../app/src/document/drawing-sketch.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { DrawingSheetSketch, HalfCubeDocument, SketchConstraint, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { autoConstrainSketch } from "../../../app/src/model/auto-constrain-run.ts";
import type { ConstraintKind } from "../../../app/src/document/types.ts";
import type { EditOutcome } from "../../../app/src/model/editors.ts";
import { openSheetSketch, sketchOnSheet, type OpenSheetSketch, type SheetSketchPlace } from "../../../app/src/model/sheet-sketch.ts";
import { SketchSession } from "../../../app/src/screens/sketch/session.ts";
import { FlatLayer, sheetProjector } from "../../fixtures/drawing/flat-layer.ts";
import { DRAWING_CASES, drawingBase, drawingDocument } from "../../fixtures/engine/drawing-cases.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { realLink } from "../model/real-engine-link.ts";

const place = { drawing: "z30", sheet: "z31" };
const mm = (value: number) => ({ value, unit: "mm" as const });

describeUnless(skipUnlessNativeRelease, "a sketch on a sheet (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  }, 60_000);
  afterAll(async () => {
    await engine.client.stop();
  });
  afterEach(() => {
    if (engine.schemaErrors.length) throw new Error(engine.schemaErrors.join("\n"));
  });

  const start = () => new DocumentStore(drawingBase());
  const open = async (main: DocumentStore, at: SheetSketchPlace): Promise<OpenSheetSketch> => (await openSheetSketch(main, realLink(engine), at))!;
  const ok = async (edit: Promise<EditOutcome>): Promise<void> => {
    const outcome = await edit;
    if (!outcome.ok) throw new Error(JSON.stringify(outcome));
  };
  const stored = (main: DocumentStore, id: string): DrawingSheetSketch | undefined => sketchOnSheet(main.getSnapshot(), place, id);
  const undoSteps = (main: DocumentStore): number => {
    let n = 0;
    while (main.undo()) n++;
    return n;
  };
  const last = <T>(list: readonly T[]): T => list.at(-1)!;

  /** A line that is level and 50 long, and a circle: five steps. */
  async function fiveSteps(s: OpenSheetSketch): Promise<void> {
    await ok(s.editor.addLine({ x: 10, y: 10 }, { x: 58, y: 12 }));
    const line = s.editor.getView().lines[0]!;
    await ok(s.editor.addConstraint("horizontal", [line.id]));
    await ok(s.editor.addDimension("distance", [line.id], mm(50), { x: 30, y: 0 }));
    await ok(s.editor.addCircle({ x: 40, y: 40 }, mm(12)));
    const drag = s.editor.beginDrag([last(s.editor.getView().points).id]);
    drag.moveTo(60, 45);
    drag.moveTo(70, 50);
    await ok(drag.end());
  }

  it("drawing, a constraint, a dimension and a drag reach the drawing at once and are one undo step of it", async () => {
    const main = start(), before = main.getSnapshot();
    const s = await open(main, place);
    expect(main.getSnapshot()).toBe(before);
    await fiveSteps(s);
    const { sketch } = stored(main, s.place.id)!;
    expect(sketch.lines).toHaveLength(1);
    const [a, b] = [sketch.points[0]!, sketch.points[1]!];
    expect(Math.hypot(b.x - a.x, b.y - a.y)).toBeCloseTo(50, 9);
    expect(a.y).toBeCloseTo(b.y, 9);
    expect(last(sketch.points)).toMatchObject({ x: expect.closeTo(70, 6) as number, y: expect.closeTo(50, 6) as number });
    expect(documentProblems(main.getSnapshot())).toEqual([]);
    await s.finish();
    expect(main.grouping).toBe(false);
    const after = main.getSnapshot();
    // The model is untouched, and one undo takes the whole sketch away.
    expect([after.timeline, after.components, after.parameters, after.nextParameter]).toEqual([before.timeline, before.components, before.parameters, before.nextParameter]);
    expect(main.undo()).toBe(true);
    expect(main.getSnapshot()).toBe(before);
    expect(main.canUndo).toBe(false);
    expect(main.redo()).toBe(true);
    expect(main.getSnapshot()).toBe(after);
  });

  it("undo goes step by step while the sketch is open and never further than its opening; saving in between is right at any time", async () => {
    const main = start(), before = main.getSnapshot();
    const s = await open(main, place);
    await fiveSteps(s);
    const five = stored(main, s.place.id)!.sketch;
    // Whoever writes backups hears of every change, also of one that is taken back.
    let heard = 0;
    const off = main.subscribe(() => heard++);
    expect(s.history.undo() && s.history.undo()).toBe(true);
    expect(stored(main, s.place.id)!.sketch.circles).toHaveLength(0);
    expect([main.isDirty, heard]).toEqual([true, 2]);
    off();
    // What is written now is a whole document with the sketch as it is seen.
    const written = main.getSnapshot(), file = JSON.parse(serializeDocument(main.snapshotToWrite())) as HalfCubeDocument;
    expect(documentProblems(file)).toEqual([]);
    expect(sketchOnSheet(file, place, s.place.id)!.sketch.circles).toHaveLength(0);
    main.markSaved(written);
    expect(main.isDirty).toBe(false);
    expect(s.history.redo() && s.history.redo()).toBe(true);
    expect(stored(main, s.place.id)!.sketch).toEqual(five);
    expect(main.isDirty).toBe(true);
    expect(s.history.redo()).toBe(false);
    expect(s.history.undo() && s.history.undo()).toBe(true);
    await s.finish();
    expect(main.undo()).toBe(true);
    expect(main.getSnapshot()).toBe(before);
    expect(main.canUndo).toBe(false);
    // The file has the sketch, the document has not.
    expect(main.isDirty).toBe(true);
  });

  it("taking everything back and ending leaves no step, a saved document saved and what could be redone", async () => {
    const main = start();
    main.commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => ({ ...d, name: `${d.name} 2` })) }));
    main.undo();
    const before = main.getSnapshot();
    main.markSaved();
    const s = await open(main, place);
    await fiveSteps(s);
    expect([main.canRedo, main.isDirty]).toEqual([false, true]);
    let steps = 0;
    while (s.history.undo()) steps++;
    expect(steps).toBe(5);
    expect(main.getSnapshot()).toBe(before);
    await s.finish();
    expect([main.canUndo, main.canRedo, main.isDirty, main.grouping]).toEqual([false, true, false, false]);
    // Nothing done at all is the same.
    const again = await open(main, place);
    await again.finish();
    expect([main.canUndo, main.canRedo, main.isDirty, main.grouping]).toEqual([false, true, false, false]);
    expect(main.redo()).toBe(true);
    expect(main.getSnapshot().drawings![0]!.name).toMatch(/ 2$/);
  });

  it("everything taken back and then drawn again is one step too, and a sketch that is emptied goes", async () => {
    const main = start(), before = main.getSnapshot();
    const s = await open(main, place);
    await fiveSteps(s);
    while (s.history.undo());
    await ok(s.editor.addLine({ x: 0, y: 0 }, { x: 9, y: 9 }));
    expect(stored(main, s.place.id)!.sketch.lines).toHaveLength(1);
    await s.finish();
    const drawn = main.getSnapshot();
    const again = await open(main, { ...place, id: s.place.id });
    await ok(again.editor.remove(again.editor.getView().lines.map((l) => l.id)));
    expect(stored(main, s.place.id)?.sketch.lines ?? []).toEqual([]);
    await ok(again.editor.remove(again.editor.getView().points.map((p) => p.id)));
    expect(stored(main, s.place.id)).toBeUndefined();
    expect(main.getSnapshot().drawings![0]!.sheets[0]).not.toHaveProperty("sketches");
    await again.finish();
    expect(main.undo()).toBe(true);
    expect(main.getSnapshot()).toBe(drawn);
    expect(undoSteps(main)).toBe(1);
    expect(main.getSnapshot()).toBe(before);
  });

  // ------------------------------------------------------------------------------------------------ the tools

  /** The sketch as the sheet has it, opened again: without the steps, the numbers of the shapes and those of the dimensions. */
  async function reopened(main: DocumentStore, s: OpenSheetSketch): Promise<OpenSheetSketch> {
    await s.finish();
    const { sketch } = stored(main, s.place.id)!;
    expect(Object.keys(sketch).sort()).toEqual(["arcs", "circles", "constraints", "lines", "points"].filter((k) => k !== "arcs" || sketch.arcs));
    return open(main, { ...place, id: s.place.id });
  }

  it("a stored sketch opens again without its steps, and every tool goes on from there", async () => {
    const main = start();
    let s = await open(main, place);
    await ok(s.editor.addRectangle({ x: 10, y: 10 }, { x: 110, y: 60 }));
    await ok(s.editor.addDimension("distance", [s.editor.getView().lines[0]!.id], mm(100), { x: 60, y: 0 }));
    s = await reopened(main, s);
    expect(s.editor.getView().dimensions[0]!.number).toBe(0);
    const [l1, l2] = s.editor.getView().lines;
    await ok(s.editor.modify("fillet", { corners: [{ a: l1!.id, b: l2!.id }], radius: mm(8) }));
    s = await reopened(main, s);
    expect(s.editor.getView().arcs).toHaveLength(1);
    await ok(s.editor.setDimension(s.editor.getView().dimensions[0]!.id, mm(120)));
    await ok(s.editor.addShape("arc", { center: { x: 150, y: 50 }, start: { x: 160, y: 50 }, end: { x: 150, y: 60 } }));
    await ok(s.editor.addShape("centerline", { a: { x: 0, y: 80 }, b: { x: 200, y: 80 } }));
    await ok(s.editor.addShape("point", { at: { x: 5, y: 90 } }));
    await ok(s.editor.addCircle({ snap: "@origin" }, mm(30)));
    s = await reopened(main, s);
    // Ids go on after the highest one of the sketch.
    const ids = (d: SketchData) => [...d.points, ...d.lines, ...d.circles, ...(d.arcs ?? []), ...d.constraints].map((x) => x.id);
    const had = ids(stored(main, s.place.id)!.sketch);
    await ok(s.editor.addLine({ x: 1, y: 100 }, { x: 40, y: 100 }));
    const has = ids(stored(main, s.place.id)!.sketch);
    expect(new Set(has).size).toBe(has.length);
    expect(had.every((id) => has.includes(id))).toBe(true);
    await ok(s.editor.setDriving(s.editor.getView().dimensions[0]!.id, false));
    await ok(s.editor.setLineType([last(s.editor.getView().lines).id], "construction"));
    expect(last(stored(main, s.place.id)!.sketch.lines).construction).toBe(true);
    await s.finish();
    expect(documentProblems(main.getSnapshot())).toEqual([]);
  });

  it("every constraint and every dimension a sheet has can be set, is stored and opens again", async () => {
    const pairs: [ConstraintKind, (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => string[]][] = [
      ["coincident", (v) => [v.lines[0]!.p2, v.lines[1]!.p1]],
      ["pointOnCurve", (v) => [v.lines[1]!.p2, v.circles[0]!.id]],
      ["horizontal", (v) => [v.lines[0]!.id]],
      ["vertical", (v) => [v.lines[0]!.id]],
      ["parallel", (v) => [v.lines[0]!.id, v.lines[1]!.id]],
      ["perpendicular", (v) => [v.lines[0]!.id, v.lines[1]!.id]],
      ["equal", (v) => [v.circles[0]!.id, v.arcs[0]!.id]],
      ["tangent", (v) => [v.lines[0]!.id, v.arcs[0]!.id]],
      ["midpoint", (v) => [v.lines[1]!.p1, v.lines[0]!.id]],
      ["concentric", (v) => [v.circles[0]!.id, v.arcs[0]!.id]],
      ["collinear", (v) => [v.lines[0]!.id, v.lines[1]!.id]],
      ["symmetric", (v) => [v.lines[0]!.p1, v.lines[0]!.p2, v.lines[1]!.id]],
      ["fix", (v) => [v.lines[0]!.p1]],
    ];
    const dimensions = [
      ["distance", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.lines[0]!.id], 60],
      ["distanceX", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.lines[0]!.p1, v.lines[0]!.p2], 45],
      ["distanceY", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.lines[0]!.p1, v.lines[0]!.p2], 6],
      ["angle", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.lines[0]!.id, v.lines[1]!.id], 40],
      ["diameter", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.circles[0]!.id], 22],
      ["radius", (v: ReturnType<OpenSheetSketch["editor"]["getView"]>) => [v.arcs[0]!.id], 11],
    ] as const;
    const main = start();
    const s = await open(main, place);
    await ok(s.editor.addLine({ x: 10, y: 10 }, { x: 60, y: 14 }));
    await ok(s.editor.addLine({ x: 20, y: 40 }, { x: 70, y: 70 }));
    await ok(s.editor.addCircle({ x: 100, y: 30 }, mm(20)));
    // The diameter the circle got from its input makes room for the one set below.
    await ok(s.editor.remove([s.editor.getView().dimensions[0]!.id]));
    await ok(s.editor.addShape("arc", { center: { x: 30, y: 100 }, start: { x: 42, y: 100 }, end: { x: 30, y: 112 } }));
    const kinds: SketchConstraint["kind"][] = [];
    const check = async (kind: SketchConstraint["kind"]) => {
      expect(documentProblems(main.getSnapshot())).toEqual([]);
      expect(last(stored(main, s.place.id)!.sketch.constraints).kind).toBe(kind);
      kinds.push(kind);
      const { sketch } = stored(main, s.place.id)!;
      const again = await engine.client.request({ type: "sketch.solve", sketch, plane: { kind: "originPlane", plane: "xy" }, diagnose: true, profiles: false }).reply;
      expect(again.message.status).toBe("solved");
      expect(s.history.undo()).toBe(true);
    };
    for (const [kind, refs] of pairs) {
      await ok(s.editor.addConstraint(kind, refs(s.editor.getView())));
      await check(kind);
    }
    for (const [kind, refs, value] of dimensions) {
      await ok(s.editor.addDimension(kind, refs(s.editor.getView()), kind === "angle" ? { value, unit: "deg" } : mm(value), { x: 40, y: 30 }));
      await check(kind);
    }
    expect(kinds).toHaveLength(19);
    await s.finish();
  });

  it("the session of the sketch window draws, snaps, trims and drags on the paper without a camera", async () => {
    const main = start();
    const s = await open(main, place);
    // An A3 sheet lying, two pixels a millimetre, its upper left corner at 20, 30.
    const projector = sheetProjector({ k: 2, x: 20, y: 30 }, { x: 0, y: 297, factor: 1 });
    const layer = new FlatLayer(projector, { width: 900, height: 700 });
    const refused: unknown[] = [];
    const session = new SketchSession({
      editor: s.editor,
      layer,
      options: { highlight: "band", colour: "green", showConstraints: true, showDimensions: true },
      reject: (r) => {
        refused.push(r);
        return Promise.resolve("cancel");
      },
      decimalComma: true,
      settings: () => main.getSnapshot().settings,
    });
    const at = (u: number, v: number): [number, number] => {
      const { x, y } = projector.toScreen(u, v)!;
      return [x, y];
    };
    const click = async (u: number, v: number) => {
      session.pointerMove(...at(u, v));
      await session.pointerDown(...at(u, v));
      await session.pointerUp(...at(u, v));
    };
    session.setTool("line");
    await click(20, 20);
    await click(120, 20);
    session.setTool("select");
    session.setTool("line");
    // Snaps onto the middle of the first line.
    await click(70, 20.4);
    await click(70, 90);
    session.setTool("select");
    const two = stored(main, s.place.id)!.sketch;
    expect(two.lines).toHaveLength(2);
    expect(two.constraints.map((c) => c.kind)).toEqual(expect.arrayContaining(["horizontal", "vertical"]));
    // The part of the first line right of the second goes.
    session.setTool("trim");
    await click(100, 20);
    session.setTool("select");
    const trimmed = stored(main, s.place.id)!.sketch;
    expect(Math.max(...trimmed.points.filter((p) => trimmed.lines.slice(0, 1).some((l) => l.p1 === p.id || l.p2 === p.id)).map((p) => p.x))).toBeCloseTo(70, 6);
    // The free end of the upright line is dragged.
    session.pointerMove(...at(70, 90));
    await session.pointerDown(...at(70, 90));
    session.pointerMove(...at(70, 100));
    session.pointerMove(...at(70, 130));
    await session.pointerUp(...at(70, 130));
    expect(Math.max(...stored(main, s.place.id)!.sketch.points.map((p) => p.y))).toBeCloseTo(130, 6);
    expect(layer.constraintAnchors().length).toBeGreaterThan(1);
    expect(refused).toEqual([]);
    session.dispose();
    await s.finish();
    expect(undoSteps(main)).toBe(1);
  });

  it("setting constraints by itself when it ends sets no dimension, and is part of the same step", async () => {
    const main = start(), before = main.getSnapshot();
    const s = await open(main, place);
    // Nearly level, upright, joined, of one size, touching.
    await ok(s.editor.addLine({ x: 10, y: 10 }, { x: 60, y: 10.05 }));
    await ok(s.editor.addLine({ x: 60, y: 10.05 }, { x: 60.02, y: 50 }));
    await ok(s.editor.addLine({ x: 10, y: 10 }, { x: 10, y: 50 }));
    await ok(s.editor.addCircle({ x: 100, y: 30 }, mm(20)));
    await ok(s.editor.addCircle({ x: 140, y: 30 }, mm(20)));
    const drawn = stored(main, s.place.id)!.sketch.constraints.map((c) => c.id);
    const report = await autoConstrainSketch(s.editor);
    expect(report).toMatchObject({ ok: true });
    const { constraints } = stored(main, s.place.id)!.sketch;
    const added = constraints.filter((c) => !drawn.includes(c.id));
    expect(added.length).toBeGreaterThan(3);
    expect(added.filter((c) => "value" in c || "driving" in c)).toEqual([]);
    expect(documentProblems(main.getSnapshot())).toEqual([]);
    await s.finish();
    expect(main.undo()).toBe(true);
    expect(main.getSnapshot()).toBe(before);
  });

  it("what the sheet could not store is refused before it is in either document, and the sketch goes on", async () => {
    const main = start();
    const s = await open(main, place);
    await ok(s.editor.addLine({ x: 1900, y: 10 }, { x: 1990, y: 10 }));
    const had = stored(main, s.place.id);
    expect(await s.editor.addLine({ x: 10, y: 10 }, { x: 2001, y: 10 })).toMatchObject({ ok: false, reason: "rejected", problem: { code: "extent_exceeded" } });
    // A value that would push the end over the edge of the largest paper is found after solving.
    const line = s.editor.getView().lines[0]!;
    await ok(s.editor.addConstraint("fix", [line.p1]));
    expect(await s.editor.addDimension("distance", [line.id], mm(150), { x: 0, y: 0 })).toMatchObject({ ok: false, reason: "rejected", problem: { code: "extent_exceeded" } });
    expect(stored(main, s.place.id)!.sketch.points).toEqual(had!.sketch.points);
    // A drag stops where the paper ends and keeps the last place that was right.
    const drag = s.editor.beginDrag([line.p2]);
    drag.moveTo(1995, 40);
    await new Promise((done) => setTimeout(done, 200));
    drag.moveTo(2400, 40);
    await ok(drag.end());
    expect(stored(main, s.place.id)!.sketch.points[1]!.x).toBeCloseTo(1995, 6);
    // As many points and curves as there may be; the next line is one too many.
    const elements = () => [s.editor.getView()].reduce((n, v) => n + v.points.length + v.lines.length, 0);
    for (let i = 0; elements() + 8 <= 400; i++) await ok(s.editor.addRectangle({ x: 10 + 60 * (i % 5), y: 20 + 15 * Math.floor(i / 5) }, { x: 50 + 60 * (i % 5), y: 30 + 15 * Math.floor(i / 5) }));
    const full = main.getSnapshot();
    expect(await s.editor.addRectangle({ x: 500, y: 20 }, { x: 540, y: 30 })).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_unsupported" } });
    expect(main.getSnapshot()).toBe(full);
    expect(documentProblems(full)).toEqual([]);
    await ok(s.editor.remove([s.editor.getView().lines[0]!.id]));
    await s.finish();
    expect(documentProblems(main.getSnapshot())).toEqual([]);
  }, 60_000);

  it("the solver takes every sketch the document can hold, however odd", async () => {
    let seed = 20261230;
    const roll = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) / 2 ** 24;
    const pick = <T>(list: readonly T[]): T => list[Math.floor(roll() * list.length)]!;
    type Node = Record<string, unknown>;
    const nodesOf = (value: unknown, into: Node[] = []): Node[] => {
      if (value === null || typeof value !== "object") return into;
      into.push(value as Node);
      for (const inner of Object.values(value)) nodesOf(inner, into);
      return into;
    };
    const everything = drawingDocument(DRAWING_CASES.find((c) => c.name === "one of everything a sketch on a sheet can say")!);
    const sketchesOf = (doc: HalfCubeDocument) => doc.drawings!.flatMap((d) => d.sheets.flatMap((x) => x.sketches ?? []));
    const all = sketchesOf(everything);
    // What fits a place, so that much of what is damaged can still be stored: names of the sketch itself, and numbers up to the farthest a sketch reaches.
    const names = [...new Set(JSON.stringify(all).match(/"(?:[plca][0-9]+|@[a-z]+(?::r[0-9]+)?)"/g))].map((n) => JSON.parse(n) as string);
    const kinds = [...new Set(all.flatMap((x) => x.sketch.constraints.map((c) => c.kind)))];
    const numbers = [0, -0, 1e-9, 1e-300, -1, 0.5, 10, 45, 180, 360, 1999.5, 2000, -2000, 5e5, 1e6];
    const status = new Map<string, number>();
    const refused: string[] = [];
    let stored = 0;
    for (let i = 0; i < 6000; i++) {
      const doc = structuredClone(everything), x = pick(sketchesOf(doc));
      for (let k = Math.floor(roll() * 3); k >= 0; k--) {
        const node = pick(nodesOf(x)), key = pick(Object.keys(node));
        if (key === undefined) continue;
        const was = node[key];
        if (typeof was === "number") node[key] = roll() < 0.5 ? pick(numbers) : was * (2 * roll() - 0.5);
        else if (key === "kind" && Array.isArray(node["refs"])) node[key] = pick(kinds);
        else if (typeof was === "string" && key !== "id") node[key] = pick(names);
        else if (typeof was === "boolean") node[key] = !was;
        else if (Array.isArray(node)) (node as unknown as unknown[]).splice(Number(key), 1);
      }
      if (documentProblems(doc).length) continue;
      stored++;
      const projected = projectedOfRefs(x.refs ?? []);
      await engine.client.request({ type: "sketch.solve", sketch: x.sketch, plane: { kind: "originPlane", plane: "xy" }, projected, diagnose: true, profiles: false }).reply.then(
        ({ message }) => status.set(message.status, (status.get(message.status) ?? 0) + 1),
        (error: { code?: string; message: string }) => refused.push(`${error.code}: ${error.message} ${JSON.stringify(x)}`),
      );
    }
    expect(refused).toEqual([]);
    expect(stored).toBeGreaterThan(1000);
    expect([...status.keys()]).toEqual(expect.arrayContaining(["solved", "conflicting"]));
  }, 120_000);
});
