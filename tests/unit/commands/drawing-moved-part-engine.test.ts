// The commands for special views after the part has changed: what follows an edge or a hole is checked where it lies now, and breaks in the scale of their own view.
// With the shapes and lines of the real engine.
import { afterEach, expect, it } from "vitest";
import type { DrawingView, Feature } from "../../../app/src/document/types.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { drawingOnEngine, type OnEngine } from "../drawing/blocks-engine.ts";
import { deg, hole, mm, part, points } from "../drawing/threaded-parts.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingIn, refusal, step, type Runs } from "./drawing-steps.ts";

const body = { body: "b900" };
const WALL = "f30:hole:p30:wall";
const slope = { id: "f40", type: "chamfer", name: "Fase", component: "root", sets: [{ edges: [{ body: "b900", edge: "f2:end:l20" }], kind: "distanceAngle", distance: mm(10), angle: deg(22.5) }] };

describeUnless(skipUnlessNativeRelease, "special views of a part that changed", () => {
  let on: OnEngine, s: Runs;
  afterEach(() => on?.close());
  const sheet = () => drawingIn(s).sheets[0]!;
  const viewId = (kind: DrawingView["kind"]): string => sheet().views.find((v) => v.kind === kind)!.id;
  const viewOf = (id: string): DrawingView => sheet().views.find((v) => v.id === id)!;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!;

  const open = async (doc: Parameters<typeof drawingOnEngine>[0]) => {
    on = await drawingOnEngine(doc);
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
  };
  const change = async (id: string, more: (f: Feature) => object) => {
    const doc = s.store.getSnapshot();
    s.store.commit({ ...doc, timeline: doc.timeline.map((f) => (f.id === id ? { ...f, ...more(f) } : f)) });
    await on.settled();
  };
  /** Puts the hole somewhere else. */
  const holeAt = (x: number) => change("f3", () => ({ sketch: points(3, [[x, 30]]).sketch }));
  /** Another length of the block, from x = 0. */
  const lengthOf = (length: number, before: number) =>
    change("f1", (f) => {
      const { sketch } = f as Extract<Feature, { type: "sketch" }>;
      return { sketch: { ...sketch, points: sketch.points.map((p) => (p.x === before ? { ...p, x: length } : p)) } };
    });
  const around = (u: number) => [{ u: u - 9, v: 10 }, { u: u + 9, v: 10 }, { u: u + 10, v: 45 }, { u: u - 10, v: 45 }];
  const drilled = () => part([100, 60, 40], [points(3, [[20, 30]]), hole("f30", 3, { throughAll: true })]);
  const toHole = { kind: "face", at: body, face: WALL } as const;

  it("a broken-out place is drawn beside where the others lie now, not where they once lay", async () => {
    await open(drilled());
    const view = viewId("front");
    await step(s, "drawing.view.addBrokenOut", { view, outline: around(20), depth: -30, hold: toHole });
    await holeAt(60);
    expect(await refusal(s, "drawing.view.addBrokenOut", { view, outline: around(63), depth: -30 })).toBe("brokenOutOverlap");
    // Where the first one was is room now.
    await step(s, "drawing.view.addBrokenOut", { view, outline: around(18), depth: -30 });
    expect((await scene()).warnings.filter((w) => w.kind === "brokenOutOff")).toEqual([]);
    // The depth of either can be changed although the stored outlines lie over each other.
    await step(s, "drawing.view.editBrokenOut", { view, index: 0, depth: -25 });
    await step(s, "drawing.view.editBrokenOut", { view, index: 1, depth: -25 });
    expect(await refusal(s, "drawing.view.editBrokenOut", { view, index: 1, outline: around(55) })).toBe("brokenOutOverlap");
    // What hangs on nothing any more stays where it is seen.
    await step(s, "drawing.view.editBrokenOut", { view, index: 0, hold: null });
    expect(viewOf(view).brokenOut![0]).not.toHaveProperty("hold");
    expect(viewOf(view).brokenOut![0]!.outline.map((p) => Math.round(p.u))).toEqual(around(60).map((p) => p.u));
  }, 60_000);

  it("an axis that followed its hole into a shorter part still ends the half section there", async () => {
    await open(part([100, 60, 40], [points(3, [[80, 30]]), hole("f30", 3, { throughAll: true })]));
    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 30 }, { u: 110, v: 30 }] });
    const view = viewId("section"), half = () => viewOf(view).cut!.half!;
    await step(s, "drawing.view.setHalf", { view, half: { to: toHole } });
    await holeAt(30);
    await lengthOf(60, 100);
    const { keep } = half();
    await step(s, "drawing.view.setHalf", { view, half: { keep: keep === "before" ? "after" : "before" } });
    expect(half()).toMatchObject({ keep: keep === "before" ? "after" : "before", hold: { anchor: { face: WALL } } });
    expect((await scene()).warnings.filter((w) => w.kind === "halfOff")).toEqual([]);
    // Drawing the line anew keeps it as well.
    await step(s, "drawing.view.editSection", { view, points: [{ u: -10, v: 28 }, { u: 70, v: 28 }] });
    expect(half()).toMatchObject({ hold: { anchor: { face: WALL } } });
    // An axis outside of the part is still refused.
    expect(await refusal(s, "drawing.view.setHalf", { view, half: { at: 80 } })).toBe("halfOutside");
  }, 60_000);

  /** Where the cutting line or circle of a view is drawn, from the upper left corner of the view it lies on: that one may move on the sheet with the size of others. */
  const onPaper = async (view: string) => {
    const { cuts, views } = await scene(), cut = cuts!.get(view)!, on = views.get(cut.view)!;
    const round = (n: number) => Math.round(n * 1e4) / 1e4 + 0;
    return cut.points.map((p) => ({ x: round(p.x - on.x), y: round(p.y - on.y) }));
  };
  const toCorner = { kind: "edge", at: body, edge: "f2:end:l20" } as const;

  it("a piece of a cutting line stays where it is seen when it is let go or hung on something else", async () => {
    await open(drilled());
    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: 20, v: -10 }, { u: 20, v: 70 }], holds: [{ leg: 0, to: toHole }] });
    const view = viewId("section"), leg = () => viewOf(view).cut!.legs[0]!;
    const stored = leg().at;
    await holeAt(60);
    expect(leg().at).toBe(stored);
    const seen = await onPaper(view);
    // Looking the other way changes nothing about what the piece hangs on.
    await step(s, "drawing.view.editSection", { view, flip: true });
    await step(s, "drawing.view.editSection", { view, flip: false });
    expect(leg()).toHaveProperty("hold");
    await step(s, "drawing.view.editSection", { view, free: [0] });
    expect(leg()).not.toHaveProperty("hold");
    expect(leg().at).toBeCloseTo(-60, 6);
    expect(await onPaper(view)).toEqual(seen);
    // It hangs on nothing now: the hole goes elsewhere and the line stays.
    await holeAt(40);
    expect(await onPaper(view)).toEqual(seen);

    await step(s, "drawing.view.editSection", { view, move: { leg: 0, at: -40 }, holds: [{ leg: 0, to: toHole }] });
    await holeAt(70);
    const followed = await onPaper(view);
    await step(s, "drawing.view.editSection", { view, holds: [{ leg: 0, to: toCorner }] });
    expect(leg().at).toBeCloseTo(-70, 6);
    expect(await onPaper(view)).toEqual(followed);
    // A piece that is moved goes where it is put, not where it was seen.
    await step(s, "drawing.view.editSection", { view, move: { leg: 0, at: -30 }, free: [0] });
    expect(leg()).toEqual({ at: -30 });
  }, 60_000);

  it("the circle of a detail stays where it is seen when it is let go or hung on something else", async () => {
    await open(drilled());
    await step(s, "drawing.view.detail", { view: viewId("top"), centre: { u: 22, v: 31 }, radius: 8, hold: toHole });
    const view = viewId("detail"), circle = () => viewOf(view).circle!;
    await holeAt(60);
    const seen = await onPaper(view);
    // Another size alone leaves it on what it hangs on.
    await step(s, "drawing.view.editDetail", { view, radius: 9 });
    await step(s, "drawing.view.editDetail", { view, radius: 8 });
    expect(circle()).toHaveProperty("hold");
    await step(s, "drawing.view.editDetail", { view, hold: null });
    expect(circle()).toEqual({ u: expect.closeTo(62, 6), v: expect.closeTo(31, 6), radius: 8 });
    expect(await onPaper(view)).toEqual(seen);
    await step(s, "drawing.view.editDetail", { view, hold: toHole });
    await holeAt(40);
    const followed = await onPaper(view);
    await step(s, "drawing.view.editDetail", { view, hold: toCorner });
    expect(circle()).toMatchObject({ u: expect.closeTo(42, 6), v: expect.closeTo(31, 6) });
    expect(await onPaper(view)).toEqual(followed);
    // A new centre goes where it is put.
    await step(s, "drawing.view.editDetail", { view, centre: { u: 10, v: 10 }, hold: toHole });
    expect(circle()).toMatchObject({ u: 10, v: 10 });
  }, 60_000);

  it("ends to keep that leave nothing out are refused", async () => {
    await open(part([1000, 60, 40], []));
    const view = viewId("front"), keep = (left: number) => ({ axis: "horizontal", low: (1000 - left) / 2, high: (1000 - left) / 2 });
    const broken = async () => (await scene()).marks.some((m) => m.owner.kind === "break");
    // The two ends together are longer than the part.
    expect(await refusal(s, "drawing.view.shorten", { view, keep: keep(-200) })).toBe("nothingToShorten");
    // 40 mm of the part take less room on the paper than the gap at 1:20, and more at 1:1.
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 20 } });
    expect(await refusal(s, "drawing.view.shorten", { view, keep: keep(40) })).toBe("nothingToShorten");
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 1 } });
    await step(s, "drawing.view.shorten", { view, keep: keep(40) });
    expect(await broken()).toBe(true);
    // Without a scale of its own a sheet with a shortened part draws it larger than one with the whole part: what counts is the sheet that comes out.
    for (const v of sheet().views) if (v.kind !== "front") await step(s, "drawing.view.remove", { view: v.id });
    await step(s, "drawing.setScale", { scale: null });
    await step(s, "drawing.view.shorten", { view, keep: keep(900) });
    const { scale } = await scene(), gap = (3 * scale.model) / scale.paper;
    expect(await broken()).toBe(true);
    expect(await refusal(s, "drawing.view.shorten", { view, keep: keep(gap + 1) })).toBe("nothingToShorten");
    expect(await refusal(s, "drawing.view.setBreaks", { view, breaks: keep(gap + 1) })).toBe("nothingToShorten");
  }, 60_000);

  it("breaks are measured in the scale of their own view", async () => {
    await open(part([1000, 60, 40], [slope]));
    await step(s, "drawing.view.addAuxiliary", { view: viewId("left"), at: body, face: "f40:chamfer:f2:end:l20" });
    const view = viewId("auxiliary"), breaks = { axis: "horizontal", low: 485, high: 485 };
    const nothing = async () => (await scene()).warnings.filter((w) => w.kind === "breakNothing" || w.kind === "breakOverlap");
    // 30 mm are left out: 30 mm of paper at 1:1, and less than the gap takes at 1:20.
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 20 } });
    await step(s, "drawing.view.set", { view, scale: { paper: 1, model: 1 } });
    await step(s, "drawing.view.setBreaks", { view, breaks });
    expect((await scene()).marks.some((m) => m.owner.kind === "break")).toBe(true);
    expect(await nothing()).toEqual([]);
    // Breaks that lose their effect stay stored, and the sheet says so.
    await step(s, "drawing.view.set", { view, scale: { paper: 1, model: 20 } });
    expect(await nothing()).toEqual([{ kind: "breakNothing", view }]);
    await step(s, "drawing.view.setBreaks", { view, breaks: null });
    expect(await nothing()).toEqual([]);
    await step(s, "drawing.setScale", { scale: { paper: 1, model: 1 } });
    expect(await refusal(s, "drawing.view.setBreaks", { view, breaks })).toBe("nothingToShorten");
    // The suggestion shortens at the scale of the view too, whatever that of the sheet is.
    await step(s, "drawing.view.shorten", { view });
    expect(await nothing()).toEqual([]);
    expect((await scene()).marks.some((m) => m.owner.kind === "break")).toBe(true);
  }, 60_000);

  it("the angle of a chamfer keeps its decimals, whatever those of its length are", async () => {
    await open(part([100, 60, 40], [slope]));
    await step(s, "drawing.dimension.addChamfer", { view: viewId("left"), at: body, face: "f40:chamfer:f2:end:l20" });
    const dimension = sheet().dimensions.at(-1)!.id, text = async () => (await scene()).dimensions.get(dimension)!.text;
    await step(s, "drawing.dimension.set", { dimension, decimals: 0 });
    await step(s, "drawing.dimension.setTolerance", { dimension, tolerance: { kind: "even", value: 1 } });
    expect(await text()).toBe("10 ±1 × 22.5°");
  }, 60_000);
});
