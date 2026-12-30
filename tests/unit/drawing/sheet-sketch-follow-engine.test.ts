// Sketches that hang on a view, from the command to the paper, with a real part: they go with their view, hold on to its edges when the part changes, and are left out of
// everything that is printed as soon as one of those edges is gone.
import { afterEach, expect, it } from "vitest";
import { commandErrorWords } from "../../../app/src/commands/common.ts";
import { projectedOfRefs } from "../../../app/src/document/drawing-sketch.ts";
import { renumberDocument } from "../../../app/src/document/renumber.ts";
import type { DrawingSheetSketch, DrawingView, Feature, HalfCubeDocument, SketchData } from "../../../app/src/document/types.ts";
import { documentProblems, serializeDocument } from "../../../app/src/document/validate.ts";
import { writeSheetDxf } from "../../../app/src/drawing/dxf/sheet/write.ts";
import { frameOf } from "../../../app/src/drawing/frames.ts";
import { writeSheetPdf } from "../../../app/src/drawing/pdf/write.ts";
import { DrawingService, MOST_OFFERED_REFS, type DrawingServiceOptions } from "../../../app/src/drawing/service.ts";
import { writeSheetSvg } from "../../../app/src/drawing/svg/write.ts";
import { EngineUserCancelledError } from "../../../app/src/engine/errors.ts";
import type { SheetInput, SheetScene } from "../../../app/src/drawing/types.ts";
import type { ProjectedGeometry } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { drawingIn, refusal, step, type Runs } from "../commands/drawing-steps.ts";
import { okResult, undoDepth } from "../commands/helpers.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingOnEngine, type OnEngine } from "./blocks-engine.ts";
import { fonts } from "./pdf/scene.ts";
import { blockDocument, plateDocument, type Cut } from "./real-parts.ts";
import { format, measure } from "./sheet-helpers.ts";

const german: Translate = Object.assign(((key, params) => formatMessage(lookup(catalogues.de, key), params)) as Translate, { language: "de" as const });
const hole = (x: number, y: number, r: number): Cut => ({ kind: "hole", side: "top", at: [x, y], r });
const HOLES = [hole(30, 30, 8), hole(90, 30, 8)];
const mm = (value: number) => ({ value, unit: "mm" as const });
type Point = { x: number; y: number };

describeUnless(skipUnlessNativeRelease, "a sketch on a view, on the part as it is (real engine)", () => {
  let on: OnEngine, s: Runs;
  afterEach(() => on?.close());

  async function start(doc: HalfCubeDocument = blockDocument([120, 60, 20], HOLES), create = true): Promise<void> {
    on = await drawingOnEngine(doc);
    s = { store: on.model.document, commands: on.model.commands };
    if (create) await on.run("drawing.create", {});
    on.model.commands.workspace.setMode("drawing");
  }
  const sheet = () => drawingIn(s).sheets[0]!;
  const viewId = (kind: DrawingView["kind"]): string => sheet().views.find((v) => v.kind === kind)!.id;
  const stored = (id: string): DrawingSheetSketch => sheet().sketches!.find((x) => x.id === id)!;
  const run = <T = unknown>(command: string, params: object = {}) => on.run<T>(command, params);
  const now = async (): Promise<{ input: SheetInput; scene: SheetScene }> => {
    const { input, pages } = await on.drawings.sheetAhead(drawingIn(s), sheet());
    return { input, scene: pages[0]! };
  };
  /** Another part under the same drawing. */
  async function rebuild(timeline: (old: Feature[]) => Feature[]): Promise<void> {
    s.store.commit((doc) => ({ ...doc, timeline: timeline(doc.timeline) }));
    await on.settled();
  }
  const cuts = (list: readonly Cut[], more: Feature[] = []) => rebuild(() => [...blockDocument([120, 60, 20], list).timeline, ...more]);
  const create = async (view: string) => (await run<{ sketch: string }>("drawing.sketch.create", { id: drawingIn(s).id, view })).sketch;
  const editor = () => on.model.commands.workspace.sketch!;
  const offered = (): ProjectedGeometry => editor().getView().projected!;
  const pointOf = (id: string): Point => offered().points.find((p) => p.id === id)!;
  const roundAt = (x: number, y: number): string => [...offered().circles, ...(offered().arcs ?? [])].find((c) => Math.hypot(pointOf(c.center).x - x, pointOf(c.center).y - y) < 1e-6)!.id;
  const lineThrough = (test: (a: Point, b: Point) => boolean): string => offered().lines.find((l) => test(pointOf(l.p1), pointOf(l.p2)))!.id;
  const constrain = (kind: string, refs: string[]) => run("sketch.constraint.add", { kind, refs });
  const addLine = async (start: Point, end: Point): Promise<SketchData["lines"][number]> => {
    await run("sketch.line.add", { start, end });
    return editor().getView().lines.at(-1)!;
  };
  /** A line that touches both holes from above. */
  async function overHoles(view: string): Promise<string> {
    const id = await create(view), line = await addLine({ x: 32, y: 41 }, { x: 88, y: 41 });
    await constrain("tangent", [line.id, roundAt(30, 30)]);
    await constrain("tangent", [line.id, roundAt(90, 30)]);
    await run("sketch.finish");
    return id;
  }
  const distance = (sketch: SketchData, x: number, y: number): number => {
    const end = (id: string): Point => sketch.points.find((p) => p.id === id)!, a = end(sketch.lines[0]!.p1), b = end(sketch.lines[0]!.p2);
    return Math.abs((x - a.x) * (b.y - a.y) - (y - a.y) * (b.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y);
  };
  const marksOf = (scene: SheetScene, id: string) => scene.marks.filter((m) => m.owner.kind === "sheetSketch" && m.owner.id === id);
  /** The first line of a sketch on the paper, as it is drawn. */
  const drawnLine = (scene: SheetScene, id: string): [Point, Point] => {
    const curve = marksOf(scene, id).flatMap((m) => (m.kind === "stroke" ? m.curves : []))[0]!;
    if (curve.kind !== "line") throw new Error("no line");
    return [curve.start, curve.end];
  };
  const near = (p: Point, q: Point, digits = 6) => expect([p.x, p.y]).toEqual([expect.closeTo(q.x, digits), expect.closeTo(q.y, digits)]);
  const sketchWarnings = (scene: SheetScene) => scene.warnings.filter((w) => w.kind.startsWith("sketch"));
  const written = (scene: SheetScene): string[] => {
    const dxf = writeSheetDxf(scene, { format });
    if (!dxf.ok) throw new Error(dxf.reason);
    return [writeSheetPdf({ scene, title: "t", fonts, picture: () => undefined }).bytes, writeSheetSvg({ scene, fonts, picture: () => undefined }).bytes, dxf.bytes].map((b) => Buffer.from(b).toString("latin1"));
  };
  /** What is printed of the sheet is the same as without the sketch. */
  async function notPrinted(id: string): Promise<void> {
    const { scene } = await now(), bare = { ...sheet() };
    bare.sketches = bare.sketches!.filter((x) => x.id !== id);
    if (!bare.sketches.length) delete bare.sketches;
    const without = (await on.drawings.sheetAhead(drawingIn(s), bare)).pages[0]!;
    const marks = marksOf(scene, id);
    expect(marks.length).toBeGreaterThan(0);
    expect(marks.every((m) => m.screenOnly === true && m.owner.kind === "sheetSketch" && m.owner.lost === true)).toBe(true);
    expect(written(scene)).toEqual(written(without));
  }

  it("goes with its view and its scale, is not there while that is off, and is deleted with it in one step", async () => {
    await start();
    const view = viewId("top"), id = await overHoles(view);
    expect(stored(id)).toMatchObject({ view, refs: [{ was: { kind: "circle", radius: expect.closeTo(8, 9) as number } }, {}] });
    /** Each end of the line lies where the view shows that place of the part. */
    const inPlace = async () => {
      const { input, scene } = await now(), paper = frameOf(input, scene, view)!.papers.model, { sketch } = stored(id), line = drawnLine(scene, id);
      [sketch.lines[0]!.p1, sketch.lines[0]!.p2].forEach((name, i) => {
        const p = sketch.points.find((q) => q.id === name)!;
        near(line[i]!, paper.at(p.x, p.y));
      });
      expect(sketchWarnings(scene)).toEqual([]);
      return { scene, line, long: Math.hypot(line[1].x - line[0].x, line[1].y - line[0].y) };
    };
    const first = await inPlace(), printed = written(first.scene);
    await step(s, "drawing.sketch.set", { sketch: id, wide: true });
    expect(written((await now()).scene)).not.toEqual(printed);
    const at = first.scene.views.get(view)!;
    await step(s, "drawing.view.move", { view, place: { x: at.x + at.width / 2 + 7, y: at.y + at.height / 2 + 5 } });
    const moved = await inPlace();
    const to = moved.scene.views.get(view)!;
    expect(Math.hypot(to.x - at.x, to.y - at.y)).toBeGreaterThan(4);
    near(moved.line[0], { x: first.line[0].x + to.x - at.x, y: first.line[0].y + to.y - at.y });
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 5 } });
    const small = await inPlace();
    expect(small.long).toBeCloseTo(Math.hypot(stored(id).sketch.points[1]!.x - stored(id).sketch.points[0]!.x, stored(id).sketch.points[1]!.y - stored(id).sketch.points[0]!.y) / 5, 6);
    expect(marksOf(small.scene, id)[0]).toMatchObject({ width: (marksOf(moved.scene, id)[0] as { width: number }).width });

    await step(s, "drawing.view.set", { view, off: true });
    expect([marksOf((await now()).scene, id), sketchWarnings((await now()).scene)]).toEqual([[], []]);
    await step(s, "drawing.view.set", { view, off: false });
    await inPlace();
    await step(s, "drawing.view.remove", { view });
    expect(sheet().sketches).toBeUndefined();
    s.store.undo();
    expect(stored(id).view).toBe(view);
  }, 60_000);

  it("follows its edges when the part changes: only what is seen, until it is edited", async () => {
    await start();
    const view = viewId("top"), id = await overHoles(view), free = await create(view);
    await addLine({ x: 10, y: 5 }, { x: 40, y: 6 });
    await run("sketch.finish");
    const before = JSON.stringify(sheet().sketches);
    await cuts([hole(30, 30, 11), hole(94, 26, 8)]);
    const { input, scene } = await now(), answer = input.answers.sketches!.get(id)!;
    expect(answer.state).toBe("ok");
    expect([distance(answer.sketch, 30, 30), distance(answer.sketch, 94, 26)]).toEqual([expect.closeTo(11, 6), expect.closeTo(8, 6)]);
    expect(sketchWarnings(scene)).toEqual([]);
    // The drawn line is the solved one, and the sketch that is tied to nothing lies where it was in the picture.
    const paper = frameOf(input, scene, view)!.papers.model, end = answer.sketch.points.find((p) => p.id === answer.sketch.lines[0]!.p1)!;
    near(drawnLine(scene, id)[0], paper.at(end.x, end.y));
    near(drawnLine(scene, free)[0], paper.at(10, 5));
    expect(input.answers.sketches!.get(free)).toMatchObject({ state: "ok", refs: [] });
    expect(input.answers.sketches!.get(free)!.sketch).toBe(stored(free).sketch);
    // The shown sheet comes to the same, and the document knows nothing of it.
    const shown = await on.show(sheet().id);
    expect([shown.phase, shown.input!.answers.sketches!.get(id)!.sketch]).toEqual(["ready", answer.sketch]);
    expect(JSON.stringify(sheet().sketches)).toBe(before);

    // Opened, looked at and closed: nothing is different and there is nothing to undo.
    const doc = s.store.getSnapshot(), depth = undoDepth(s.store);
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    expect(on.model.commands.workspace.getState().sheetSketch).toEqual({ drawing: drawingIn(s).id, sheet: sheet().id, id, view });
    expect(distance(editor().getView() as unknown as SketchData, 30, 30)).toBeCloseTo(11, 6);
    await run("sketch.finish");
    expect([s.store.getSnapshot() === doc, undoDepth(s.store)]).toEqual([true, depth]);
    // The first change stores it as it is seen, with the places it was solved for.
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    await addLine({ x: 5, y: 50 }, { x: 15, y: 55 });
    await run("sketch.finish");
    expect(undoDepth(s.store)).toBe(depth + 1);
    expect(distance(stored(id).sketch, 30, 30)).toBeCloseTo(11, 6);
    expect(stored(id).refs!.map((r) => (r.was as { radius: number }).radius).sort((a, b) => a - b)).toEqual([expect.closeTo(8, 6), expect.closeTo(11, 6)]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  }, 60_000);

  it("holds on to an edge that is gone or cut in two no more: seen in its last place, never printed, until its constraint is deleted", async () => {
    await start();
    const view = viewId("top"), id = await create(view);
    const left = lineThrough((a, b) => a.x < 1e-6 && b.x < 1e-6);
    const line = await addLine({ x: 1, y: 40 }, { x: 32, y: 41 });
    await constrain("pointOnCurve", [line.p1, left]);
    await constrain("tangent", [line.id, roundAt(30, 30)]);
    await run("sketch.finish");
    const had = stored(id);
    // The hole beside it stays, and the sketch is not moved onto that one.
    const whole = s.store.getSnapshot().timeline;
    await rebuild((old) => old.filter((f) => f.id !== "f100" && f.id !== "f101"));
    let { input, scene } = await now();
    expect(sketchWarnings(scene)).toEqual([{ kind: "sketchLost", sketch: id, view }]);
    const paper = frameOf(input, scene, view)!.papers.model, last = drawnLine(scene, id);
    had.sketch.points.slice(0, 2).forEach((p, i) => near(last[i]!, paper.at(p.x, p.y)));
    await notPrinted(id);
    expect(stored(id)).toBe(had);
    // The hole is back: so is the sketch.
    await rebuild(() => whole);
    expect(sketchWarnings((await now()).scene)).toEqual([]);
    // The left edge in two pieces is neither of them.
    await cuts([...HOLES, { kind: "pocket", side: "left", from: [25, 5], to: [35, 25], depth: 10 }]);
    expect(sketchWarnings((await now()).scene)).toEqual([{ kind: "sketchLost", sketch: id, view }]);
    await notPrinted(id);

    // Open it, delete the constraint, and it is printed again.
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    expect(offered().lines.some((l) => l.id === left)).toBe(false);
    const gone = editor().getView().constraints.find((c) => c.refs.includes(left))!;
    await run("sketch.remove", { ids: [gone.id] });
    await run("sketch.finish");
    expect(stored(id).refs).toHaveLength(1);
    ({ input, scene } = await now());
    expect([input.answers.sketches!.get(id)!.state, sketchWarnings(scene), marksOf(scene, id).some((m) => m.screenOnly)]).toEqual(["ok", [], false]);
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  }, 60_000);

  it("a sketch that was edited while its edge was gone holds on to it again as soon as that is back", async () => {
    await start();
    const view = viewId("top"), id = await create(view), line = await addLine({ x: 31, y: 31 }, { x: 60, y: 32 });
    await constrain("coincident", [line.p1, roundAt(30, 30).replace("@edge:", "@center:")]);
    await run("sketch.finish");
    const whole = s.store.getSnapshot().timeline;
    await rebuild((old) => old.filter((f) => f.id !== "f100" && f.id !== "f101"));
    expect(sketchWarnings((await now()).scene)).toEqual([{ kind: "sketchLost", sketch: id, view }]);
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    const drag = editor().beginDrag([line.p1]);
    drag.moveTo(60, 50);
    expect(await drag.end()).toMatchObject({ ok: true });
    await run("sketch.finish");
    const end = (sketch: SketchData) => sketch.points.find((p) => p.id === line.p1)!, kept = stored(id);
    near(end(kept.sketch), { x: 60, y: 50 });
    await rebuild(() => whole);
    const { input, scene } = await now(), answer = input.answers.sketches!.get(id)!;
    expect([answer.state, sketchWarnings(scene)]).toEqual(["ok", []]);
    near(end(answer.sketch), { x: 30, y: 30 });
    near(drawnLine(scene, id)[0], frameOf(input, scene, view)!.papers.model.at(30, 30));
    expect(stored(id)).toBe(kept);
  }, 60_000);

  it("a stored sketch whose points break its own constraints is solved before it is shown, one that holds is shown as it is stored", async () => {
    await start();
    const view = viewId("top"), id = await overHoles(view), free = await create(view), line = await addLine({ x: 10, y: 5 }, { x: 40, y: 6 });
    await constrain("horizontal", [line.id]);
    await run("sketch.finish");
    const answers = async () => (await now()).input.answers.sketches!;
    expect((await answers()).get(id)!.sketch).toBe(stored(id).sketch);
    expect((await answers()).get(free)!.sketch).toBe(stored(free).sketch);
    const crooked = (x: DrawingSheetSketch): DrawingSheetSketch => ({ ...x, sketch: { ...x.sketch, points: x.sketch.points.map((p, i) => (i === 0 ? { ...p, y: p.y + 3 } : p)) } });
    s.store.commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((one) => ({ ...one, sketches: one.sketches!.map(crooked) })) })) }));
    const after = await answers(), level = after.get(free)!.sketch.points;
    expect([distance(after.get(id)!.sketch, 30, 30), distance(after.get(id)!.sketch, 90, 30)]).toEqual([expect.closeTo(8, 6), expect.closeTo(8, 6)]);
    expect(level[0]!.y).toBeCloseTo(level[1]!.y, 6);
  }, 60_000);

  it("moving a number of a sketch that cannot be solved does not make it one that holds", async () => {
    await start();
    const view = viewId("top"), id = await create(view), line = await addLine({ x: 31, y: 31 }, { x: 88, y: 32 });
    await constrain("coincident", [line.p1, roundAt(30, 30).replace("@edge:", "@center:")]);
    await run("sketch.dimension.add", { kind: "distance", refs: [line.id], value: "60 mm" });
    await constrain("coincident", [line.p2, roundAt(90, 30).replace("@edge:", "@center:")]).catch(() => undefined);
    await constrain("pointOnCurve", [line.p2, roundAt(90, 30)]).catch(() => undefined);
    await run("sketch.finish");
    const places = stored(id).refs!.map((r) => r.was);
    expect(places).toHaveLength(2);
    await cuts([hole(15, 30, 8), hole(110, 30, 4)]);
    expect(sketchWarnings((await now()).scene)).toEqual([{ kind: "sketchUnsolved", sketch: id, view }]);
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    const { id: length } = editor().getView().dimensions.find((d) => d.kind === "distance")!;
    expect(await editor().moveLabel(length, { x: 60, y: 45 })).toMatchObject({ ok: true });
    // Nothing was solved, so the places it was solved for last stay.
    expect(stored(id).refs!.map((r) => r.was)).toEqual(places);
    await run("sketch.finish");
    expect(sketchWarnings((await now()).scene)).toEqual([{ kind: "sketchUnsolved", sketch: id, view }]);
    await notPrinted(id);
    // An edit that is solved stores where the edges are now.
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    await run("sketch.remove", { ids: [length] });
    await run("sketch.finish");
    expect(stored(id).refs!.map((r) => r.was)).not.toEqual(places);
    expect(sketchWarnings((await now()).scene)).toEqual([]);
  }, 60_000);

  it("a sketch that cannot be solved with the moved edges is told of by itself and not printed", async () => {
    await start();
    const view = viewId("top"), id = await create(view), line = await addLine({ x: 31, y: 31 }, { x: 88, y: 32 });
    const centre = (ref: string) => ref.replace("@edge:", "@center:");
    await constrain("coincident", [line.p1, centre(roundAt(30, 30))]);
    await run("sketch.dimension.add", { kind: "distance", refs: [line.id], value: "60 mm" });
    await constrain("pointOnCurve", [line.p2, roundAt(90, 30)]).catch(() => undefined);
    await run("sketch.finish");
    // 60 mm from the one middle never reach the rim of a hole 100 mm away.
    await cuts([hole(15, 30, 8), hole(110, 30, 4)]);
    const { scene } = await now();
    expect(sketchWarnings(scene)).toEqual([{ kind: "sketchUnsolved", sketch: id, view }]);
    await notPrinted(id);
    // It opens, and without its length it holds again.
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: id });
    await run("sketch.remove", { ids: [editor().getView().dimensions.find((d) => d.kind === "distance")!.id] });
    await run("sketch.finish");
    expect(sketchWarnings((await now()).scene)).toEqual([]);
  }, 60_000);

  it("arcs and corners hold too, and an arc that became something else is lost", async () => {
    await start(blockDocument([120, 60, 20], []));
    const upright = on.model.getModelView().bodies[0]!, points = upright.mesh.edgePoints;
    const corner = upright.edges.find((e) => [e.pointStart, e.pointStart + e.pointCount - 1].every((i) => Math.abs(points[3 * i]!) < 1e-6 && Math.abs(points[3 * i + 1]!) < 1e-6))!;
    const rounded = (r: number) => ({ id: "f900", type: "fillet", name: "R", component: "root", sets: [{ edges: [{ body: "b900", edge: corner.refName ?? corner.name }], radius: mm(r) }] }) as unknown as Feature;
    await cuts([], [rounded(12)]);
    const view = viewId("top"), id = await create(view), arc = offered().arcs[0]!;
    // Counter-clockwise in the picture, from the left side down to the front.
    near(pointOf(arc.center), { x: 12, y: 12 });
    near(pointOf(arc.start), { x: 0, y: 12 });
    near(pointOf(arc.end), { x: 12, y: 0 });
    const line = await addLine({ x: 1, y: 8 }, { x: 8, y: 1 });
    await constrain("tangent", [line.id, arc.id]);
    const far = offered().points.find((p) => p.id.startsWith("@vertex:r") && Math.hypot(p.x - 120, p.y - 60) < 1e-6)!;
    const other = await addLine({ x: 60, y: 30 }, { x: 118, y: 59 });
    await constrain("coincident", [other.p2, far.id]);
    await run("sketch.finish");
    expect(stored(id).refs!.map((r) => `${r.anchor.kind} ${r.was.kind}`)).toEqual(["edge arc", "vertex point"]);
    await cuts([], [rounded(20)]);
    const { input } = await now(), answer = input.answers.sketches!.get(id)!;
    expect(answer.state).toBe("ok");
    expect(distance(answer.sketch, 20, 20)).toBeCloseTo(20, 6);
    await cuts([]);
    expect(sketchWarnings((await now()).scene)).toEqual([{ kind: "sketchLost", sketch: id, view }]);
  }, 60_000);

  it("lies on a straight section, a detail and an auxiliary view in the lengths of the part, and follows there", async () => {
    const slope = (distance: number) => ({ id: "f40", type: "chamfer", name: "Fase", component: "root", sets: [{ edges: [{ body: "b900", edge: "f2:end:l20" }], kind: "distanceAngle", distance: mm(distance), angle: { value: 30, unit: "deg" } }] }) as unknown as Feature;
    // The cut runs through a pocket whose far edge is seen behind it.
    const pocket = (to: number): Cut => ({ kind: "pocket", side: "top", from: [50, 20], to: [to, 40], depth: 8 });
    await start(blockDocument([120, 60, 20], [...HOLES, pocket(70)]));
    await cuts([...HOLES, pocket(70)], [slope(10)]);
    const { view: section } = await step<{ view: string }>(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 30 }, { u: 130, v: 30 }] });
    const { view: detail } = await step<{ view: string }>(s, "drawing.view.detail", { view: viewId("top"), centre: { u: 30, v: 30 }, radius: 14 });
    const { view: auxiliary } = await step<{ view: string }>(s, "drawing.view.addAuxiliary", { view: viewId("left"), at: { body: "b900" }, face: "f40:chamfer:f2:end:l20" });
    const made = new Map<string, string>(), lengths: number[] = [];
    for (const view of [section, detail, auxiliary]) {
      const id = await create(view), edges = offered();
      expect(edges.lines.length + edges.circles.length).toBeGreaterThan(0);
      if (view === detail) {
        const line = await addLine({ x: 25, y: 39 }, { x: 35, y: 39 });
        await constrain("tangent", [line.id, roundAt(30, 30)]);
      } else {
        // On the longest line of the picture: the far edge of the pocket in the section, the length of the slope in the other one.
        const longest = [...edges.lines].sort((a, b) => Math.hypot(pointOf(b.p1).x - pointOf(b.p2).x, pointOf(b.p1).y - pointOf(b.p2).y) - Math.hypot(pointOf(a.p1).x - pointOf(a.p2).x, pointOf(a.p1).y - pointOf(a.p2).y))[0]!;
        const [a, b] = [pointOf(longest.p1), pointOf(longest.p2)];
        lengths.push(Math.hypot(a.x - b.x, a.y - b.y));
        const line = await addLine({ x: a.x + 1, y: a.y + 1 }, { x: (a.x + b.x) / 2 + 3, y: (a.y + b.y) / 2 + 3 });
        await constrain("pointOnCurve", [line.p1, longest.id]);
      }
      await run("sketch.finish");
      made.set(view, id);
    }
    expect(lengths).toEqual([expect.closeTo(20, 6), expect.closeTo(120, 6)]);
    expect(sketchWarnings((await now()).scene)).toEqual([]);
    await cuts([hole(30, 30, 10), hole(90, 30, 8), pocket(76)], [slope(14)]);
    const { input, scene } = await now();
    expect(sketchWarnings(scene)).toEqual([]);
    expect(distance(input.answers.sketches!.get(made.get(detail)!)!.sketch, 30, 30)).toBeCloseTo(10, 6);
    for (const [view, id] of made) {
      const { state, refs, sketch } = input.answers.sketches!.get(id)!;
      expect([view, state]).toEqual([view, "ok"]);
      if (view === detail) continue;
      // The end of the line lies on its edge where that is now.
      const edge = projectedOfRefs(refs).points, a = edge[0]!, b = edge[1]!, p = sketch.points.find((q) => q.id === sketch.lines[0]!.p1)!;
      expect(Math.abs((p.x - a.x) * (b.y - a.y) - (p.y - a.y) * (b.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y)).toBeLessThan(1e-6);
    }
  }, 90_000);

  it("is refused on a view that shows lengths otherwise, and not drawn when its view becomes one", async () => {
    await start();
    if (!sheet().views.some((v) => v.kind === "pictorial")) await run("drawing.view.add", { id: drawingIn(s).id, kind: "pictorial" });
    const pictorial = viewId("pictorial");
    const { view: bent } = await step<{ view: string }>(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 30 }, { u: 60, v: 30 }, { u: 110, v: 70 }], bend: true });
    const words = async (view: string) => {
      const answer = await s.commands.run("drawing.sketch.create", { id: drawingIn(s).id, view });
      if (answer.ok) throw new Error("not refused");
      return commandErrorWords(german, answer.error);
    };
    expect(await words(pictorial)).toMatch(/^An einem Schrägbild/);
    s.store.commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((one) => ({ ...one, views: one.views.map((v) => (v.id === pictorial ? { ...v, explode: { amount: 1 } } : v)) })) })) }));
    expect(await words(pictorial)).toMatch(/^An einer Explosionsansicht/);
    expect(await words(bent)).toMatch(/^An einem abgeknickten Schnitt/);
    expect(await refusal(s, "drawing.sketch.create", { view: "z99999" })).toBe("not_found");
    const front = viewId("front"), id = await create(front);
    await addLine({ x: 10, y: 5 }, { x: 40, y: 6 });
    await run("sketch.finish");
    await step(s, "drawing.view.shorten", { view: front, keep: { axis: "horizontal", low: 20, high: 20 } });
    const { scene } = await now();
    expect(sketchWarnings(scene)).toEqual([{ kind: "sketchNoView", sketch: id, view: front, reason: "shortened" }]);
    expect(marksOf(scene, id)).toEqual([]);
    expect(await words(front)).toMatch(/^An einer gekürzten Ansicht/);
    expect(await refusal(s, "drawing.sketch.edit", { sketch: id })).toBe("notFromHere");
  }, 60_000);

  it("solves a sketch once until something it hangs on moves, and stops between two sketches when it is cancelled", async () => {
    await start();
    const view = viewId("top");
    await overHoles(view);
    await overHoles(view);
    const { store } = s, solves: number[] = [], cancelled: number[] = [];
    let hold: (() => void) | null = null;
    const link = (on.model as unknown as { link: DrawingServiceOptions["link"] }).link;
    const watched: DrawingServiceOptions["link"] = {
      isReady: () => link.isReady(),
      onReady: (listener) => link.onReady(listener),
      request: (command, options) => {
        const handle = link.request(command, options);
        if (command.type === "sketch.solve") {
          solves.push(handle.id);
          hold?.();
        }
        return handle;
      },
      cancel: (id) => {
        cancelled.push(id);
        link.cancel(id);
      },
    };
    const service = new DrawingService({ link: watched, document: store, model: on.model.sync, measure: async () => measure });
    try {
      const make = (signal?: AbortSignal) => service.sheetAhead(drawingIn(s), sheet(), signal);
      await make();
      expect(solves).toHaveLength(2);
      await make();
      // Moved by less than counts as moved.
      await cuts([hole(30.001, 30, 8), hole(90, 30, 8)]);
      await make();
      expect(solves).toHaveLength(2);
      solves.length = 0;
      await cuts([hole(32, 30, 9), hole(90, 30, 8)]);
      const stop = new AbortController();
      hold = () => queueMicrotask(() => stop.abort());
      await expect(make(stop.signal)).rejects.toMatchObject({ problem: { code: "cancelled" } });
      expect([solves.length, cancelled]).toEqual([1, [solves[0]]]);
      hold = null;
      const { input } = await make();
      expect([...input.answers.sketches!.values()].map((a) => a.state)).toEqual(["ok", "ok"]);
      const asked = solves.length;
      expect(asked).toBeLessThanOrEqual(3);
      // Known now, also after something else on the sheet was changed.
      await step(s, "drawing.setScale", { scale: { paper: 1, model: 2 } });
      await make();
      expect(solves).toHaveLength(asked);
    } finally {
      service.dispose();
    }
  }, 60_000);

  it("a long solve for the paper can be cancelled by the user, and the sketches after it are not begun", async () => {
    await start();
    const view = viewId("top");
    await overHoles(view);
    await overHoles(view);
    await cuts([hole(32, 30, 9), hole(90, 30, 8)]);
    const link = (on.model as unknown as { link: DrawingServiceOptions["link"] }).link;
    let solves = 0;
    const stuck: DrawingServiceOptions["link"] = {
      isReady: () => link.isReady(),
      onReady: (listener) => link.onReady(listener),
      request: (command, options) => {
        if (command.type !== "sketch.solve") return link.request(command, options);
        solves++;
        // The notice with its button is there for work with a busy context only (EngineClient.getBusy); this is what the client answers when it is pressed.
        const reply = options?.busy ? Promise.reject(new EngineUserCancelledError(0)) : new Promise<never>(() => undefined);
        return { id: 0, reply };
      },
      cancel: (id) => link.cancel(id),
    };
    const service = new DrawingService({ link: stuck, document: s.store, model: on.model.sync, measure: async () => measure });
    try {
      await expect(service.sheetAhead(drawingIn(s), sheet())).rejects.toMatchObject({ problem: { code: "cancelled" } });
      expect(solves).toBe(1);
    } finally {
      service.dispose();
    }
  }, 60_000);

  it("a view with too many edges offers none, and says how many there are", async () => {
    const n = 1100, points = Array.from({ length: n }, (_, i): [number, number] => [200 * Math.cos((2 * Math.PI * i) / n), 200 * Math.sin((2 * Math.PI * i) / n)]);
    await start(plateDocument("xy", points, 10));
    const opened = await run<{ sketch: string; edgesLeftOut?: number }>("drawing.sketch.create", { id: drawingIn(s).id, view: viewId("top") });
    expect(opened.edgesLeftOut).toBeGreaterThan(MOST_OFFERED_REFS);
    expect(on.model.commands.workspace.getState().sheetSketch!.edgesLeftOut).toBe(opened.edgesLeftOut);
    expect(editor().getView().projected ?? null).toBeNull();
    await addLine({ x: 0, y: 0 }, { x: 10, y: 0 });
    await run("sketch.finish");
    expect(stored(opened.sketch).sketch.lines).toHaveLength(1);
  }, 90_000);

  it("a project whose ids were changed to join another one keeps its sketch on the same edges", async () => {
    await start();
    const id = await overHoles(viewId("top")), solved = stored(id).sketch.points.map(({ x, y }) => [x, y]);
    const joined = renumberDocument(JSON.parse(serializeDocument(s.store.getSnapshot())) as HalfCubeDocument, { mark: "q", top: "root" });
    expect(documentProblems(joined)).toEqual([]);
    await on.close();
    await start(joined, false);
    const own = sheet().sketches![0]!, { input, scene } = await now();
    expect(own.refs!.map((r) => r.id)).toEqual(["@edge:rq", "@edge:rq"].map((p, i) => p + stored(own.id).refs![i]!.id.slice(p.length)));
    expect([input.answers.sketches!.get(own.id)!.state, sketchWarnings(scene)]).toEqual(["ok", []]);
    expect(own.sketch.points.map(({ x, y }) => [x, y])).toEqual(solved);
    await run("drawing.sketch.edit", { id: drawingIn(s).id, sketch: own.id });
    await addLine({ x: 5, y: 50 }, { x: 15, y: 55 });
    await constrain("tangent", [editor().getView().lines.at(-1)!.id, roundAt(30, 30)]);
    okResult(await s.commands.run("sketch.finish", {}));
    expect(documentProblems(s.store.getSnapshot())).toEqual([]);
  }, 60_000);
});
