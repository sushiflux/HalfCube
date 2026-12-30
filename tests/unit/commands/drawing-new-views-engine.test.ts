// The commands for half sections, broken-out places, breaks, auxiliary and exploded views, centre lines, chamfers and rows of dimensions, with the shapes and lines of
// the real engine.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DrawingDimension, DrawingScale, DrawingView } from "../../../app/src/document/types.ts";
import { BALLOON_ROOM } from "../../../app/src/drawing/balloons.ts";
import { roomOf } from "../../../app/src/drawing/layout.ts";
import { factorOf, SCALES } from "../../../app/src/drawing/paper.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { drawingOnEngine, type OnEngine } from "../drawing/blocks-engine.ts";
import { bolt, deg, hole, mm, part, points } from "../drawing/threaded-parts.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingIn, refusal, step, type Runs } from "./drawing-steps.ts";

const chamfer = (id: string, edge: string, set: object) => ({ id, type: "chamfer", name: "Fase", component: "root", sets: [{ edges: [{ body: "b900", edge }], kind: "equal", distance: mm(2), ...set }] });
const body = { body: "b900" };
const SLOPE = "f40:chamfer:f2:end:l21", SMALL = "f41:chamfer:f2:end:l23";
const COUNTERBORE = { holeType: "counterbore", counterboreDiameter: mm(15), counterboreDepth: mm(9), diameter: mm(9), throughAll: true };

describeUnless(skipUnlessNativeRelease, "new views of one part", () => {
  let on: OnEngine, s: Runs;
  const sheet = () => drawingIn(s).sheets[0]!;
  const viewId = (kind: DrawingView["kind"]): string => sheet().views.find((v) => v.kind === kind)!.id;
  const viewOf = (id: string): DrawingView => sheet().views.find((v) => v.id === id)!;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!;
  const kinds = async (kind: string): Promise<number> => (await scene()).marks.filter((m) => m.owner.kind === kind).length;

  beforeAll(async () => {
    // 100 x 60 x 40 with two counterbored holes in the middle line, a slope on the right and a small chamfer on the left.
    on = await drawingOnEngine(part([100, 60, 40], [points(3, [[20, 30], [45, 30]]), hole("f30", 3, COUNTERBORE, 2), chamfer("f40", "f2:end:l21", { kind: "distanceAngle", distance: mm(40), angle: deg(35) }), chamfer("f41", "f2:end:l23", { distance: mm(4) })]));
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
  }, 60_000);
  afterAll(() => on?.close());

  it("a section ends at the axis of a hole, on the side that is asked for, and is whole again", async () => {
    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 30 }, { u: 110, v: 30 }] });
    const id = viewId("section"), half = () => viewOf(id).cut!.half;
    await step(s, "drawing.view.setHalf", { view: id, half: { to: { kind: "face", at: body, face: "f30:hole:p31:wall" } } });
    expect(half()).toMatchObject({ hold: { anchor: { face: "f30:hole:p31:wall" } } });
    expect(await kinds("seam")).toBeGreaterThan(0);
    const kept = half()!.keep;
    await step(s, "drawing.view.setHalf", { view: id, half: { keep: kept === "before" ? "after" : "before" } });
    expect(half()).toMatchObject({ at: expect.any(Number) as number, hold: { anchor: { face: "f30:hole:p31:wall" } } });
    expect(half()!.keep).not.toBe(kept);
    expect(await refusal(s, "drawing.view.setHalf", { view: id, half: { at: 5000 } })).toBe("halfOutside");
    expect(await refusal(s, "drawing.view.setHalf", { view: id, half: { to: { kind: "face", at: body, face: "f2:end" } } })).toBe("halfNoAxis");
    await step(s, "drawing.view.setHalf", { view: id, half: null });
    expect(viewOf(id).cut).not.toHaveProperty("half");
    expect(await refusal(s, "drawing.view.setHalf", { view: viewId("top"), half: {} })).toBe("notFromHere");
    await step(s, "drawing.view.remove", { view: id });
  });

  it("a half section is made in one undo step, the same as one that is halved afterwards", async () => {
    for (const points of [[{ u: -10, v: 30 }, { u: 110, v: 30 }], [{ u: 110, v: 30 }, { u: -10, v: 30 }], [{ u: 50, v: 70 }, { u: 50, v: -10 }]]) {
      // step() itself asks for exactly one undo step.
      await step(s, "drawing.view.section", { view: viewId("top"), points, half: true });
      const id = viewId("section"), made = viewOf(id).cut!.half;
      await step(s, "drawing.view.setHalf", { view: id, half: null });
      await step(s, "drawing.view.setHalf", { view: id, half: {} });
      expect(made).toEqual(viewOf(id).cut!.half);
      expect(made!.at).toBeCloseTo(Math.abs(points[0]!.u - points[1]!.u) > 1 ? 50 * Math.sign(points[1]!.u - points[0]!.u) : -30, 6);
      await step(s, "drawing.view.remove", { view: id });
    }
    const stepped = [{ u: -10, v: 30 }, { u: 40, v: 30 }, { u: 40, v: 20 }, { u: 110, v: 20 }];
    expect(await refusal(s, "drawing.view.section", { view: viewId("top"), points: stepped, half: true })).toBe("halfOneLeg");
    expect(sheet().views.some((v) => v.kind === "section")).toBe(false);
  });

  it("a broken-out place shows what lies behind it, moves, and does not go with a break", async () => {
    const view = viewId("front"), around = (u: number) => [{ u: u - 9, v: 10 }, { u: u + 9, v: 10 }, { u: u + 10, v: 45 }, { u: u - 10, v: 45 }];
    const { index } = await step<{ index: number }>(s, "drawing.view.addBrokenOut", { view, outline: around(20), depthTo: { kind: "face", at: body, face: "f30:hole:p30:wall" } });
    expect(index).toBe(0);
    // Front view: 30 mm behind the front side at y = 0, so its depth towards the eye is -30.
    expect(viewOf(view).brokenOut![0]).toMatchObject({ depth: expect.closeTo(-30, 6) as number, depthHold: { face: "f30:hole:p30:wall" } });
    expect(await kinds("hatch")).toBeGreaterThan(0);
    expect((await scene()).warnings.filter((w) => w.kind === "brokenOutOff")).toEqual([]);
    expect(await refusal(s, "drawing.view.addBrokenOut", { view, outline: around(25) })).toBe("brokenOutOverlap");
    expect(await refusal(s, "drawing.view.addBrokenOut", { view, outline: around(60), depth: 500 })).toBe("noDepth");
    expect(await refusal(s, "drawing.view.addBrokenOut", { view, outline: [{ u: 60, v: 5 }, { u: 70, v: 15 }, { u: 70, v: 5 }, { u: 60, v: 15 }] })).toBe("outlineCrosses");
    expect(await refusal(s, "drawing.view.setBreaks", { view, breaks: { axis: "horizontal", low: 10, high: 10 } })).toBe("notWithBreaks");
    await step(s, "drawing.view.editBrokenOut", { view, index, outline: around(45), depth: -30 });
    expect(viewOf(view).brokenOut![0]).not.toHaveProperty("depthHold");
    expect(await refusal(s, "drawing.view.removeBrokenOut", { view, index: 4 })).toBe("notFromHere");
    await step(s, "drawing.view.removeBrokenOut", { view, index });
    expect(viewOf(view)).not.toHaveProperty("brokenOut");
  });

  it("a view is broken in several places", async () => {
    const view = viewId("top");
    await step(s, "drawing.view.setBreaks", { view, breaks: { axis: "horizontal", low: 8, high: 8, keep: [{ from: 40, to: 52 }] } });
    expect(viewOf(view).shorten).toEqual({ axis: "horizontal", low: 8, high: 8, keep: [{ from: 40, to: 52 }] });
    expect(await kinds("break")).toBe(4);
    expect(await refusal(s, "drawing.view.setBreaks", { view, breaks: { axis: "horizontal", low: 8, high: 8, keep: [{ from: 40, to: 52 }, { from: 50, to: 60 }] } })).toBe("breaksOverlap");
    expect(await refusal(s, "drawing.view.setBreaks", { view, breaks: { axis: "horizontal", low: 60, high: 60 } })).toBe("nothingToShorten");
    await step(s, "drawing.view.setBreaks", { view, breaks: null });
    expect(viewOf(view)).not.toHaveProperty("shorten");
  });

  it("an auxiliary view looks straight at a slope, and not at what a side shows already", async () => {
    const view = viewId("front");
    expect(await refusal(s, "drawing.view.addAuxiliary", { view, at: body, face: "f2:end" })).toBe("sideShowsIt");
    expect(await refusal(s, "drawing.view.addAuxiliary", { view, at: body, face: "f30:hole:p30:wall" })).toBe("notFlatFace");
    await step(s, "drawing.view.addAuxiliary", { view, at: body, face: SLOPE });
    const made = viewOf(viewId("auxiliary"));
    expect(made).toMatchObject({ from: view, letter: "A", facing: { face: { face: SLOPE } } });
    const towards = made.facing!.last;
    expect([towards.x, towards.y, towards.z]).toEqual([expect.closeTo(Math.sin((35 * Math.PI) / 180), 6), expect.closeTo(0, 6), expect.closeTo(Math.cos((35 * Math.PI) / 180), 6)]);
    expect(await kinds("facing")).toBeGreaterThan(0);
    await step(s, "drawing.view.remove", { view: made.id });
  });

  it("chamfers get their length and angle, on free paper", async () => {
    const view = viewId("front"), said: string[] = [];
    for (const face of [SMALL, SLOPE]) {
      const { dimension } = await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.addChamfer", { view, at: body, face });
      const drawn = await scene();
      said.push(drawn.dimensions.get(dimension.id)!.text);
      expect(drawn.warnings.filter((w) => w.kind === "overlap" && w.dimensions.includes(dimension.id))).toEqual([]);
      expect(dimension.place).toMatchObject({ kind: "leader" });
    }
    expect(said).toEqual(["4 × 45°", "40 × 35°"]);
    expect(await refusal(s, "drawing.dimension.addChamfer", { view: viewId("top"), at: body, face: SMALL })).toBe("chamferNotInView");
    expect(await refusal(s, "drawing.dimension.addChamfer", { view, at: body })).toBe("invalid_params");
  });

  it("a centre line lies between two edges, once", async () => {
    const view = viewId("top"), edge = (name: string) => ({ kind: "edge", at: body, edge: name });
    const params = { view, a: edge("f2:start:l20"), b: edge("f2:start:l22") };
    const { centre } = await step<{ centre: { id: string } }>(s, "drawing.centre.add", params);
    expect((await scene()).marks.some((m) => m.owner.kind === "centre" && m.owner.id === centre.id)).toBe(true);
    expect(await refusal(s, "drawing.centre.add", params)).toBe("centreThere");
    expect(await refusal(s, "drawing.centre.add", { ...params, b: edge("f2:start:l21") })).toBe("notParallel");
    await step(s, "drawing.centre.delete", { centre: centre.id });
    expect(sheet()).not.toHaveProperty("centres");
  });

  it("a row of dimensions leaves out nothing without saying so, and moves no other one", async () => {
    const view = viewId("top"), before = sheet().dimensions, wall = (p: string) => ({ kind: "face", at: body, face: `f30:hole:${p}:wall` });
    const low = { kind: "extent", axis: "x", end: "low" }, high = { kind: "extent", axis: "x", end: "high" }, place = { kind: "row", side: "above", row: 1 };
    const chain = await step<{ dimensions: DrawingDimension[]; skipped: number[] }>(s, "drawing.dimension.addChain", { view, refs: [wall("p31"), low, wall("p30"), high], axis: "horizontal", place });
    expect(chain.dimensions.map((d) => d.was).sort((a, b) => a - b)).toEqual([20, 25, 55].map((n) => expect.closeTo(n, 6)));
    const base = await step<{ dimensions: DrawingDimension[] }>(s, "drawing.dimension.addBaseline", { view, refs: [low, wall("p30"), wall("p31")], axis: "horizontal", place });
    expect(base.dimensions.map((d) => d.was)).toEqual([20, 45].map((n) => expect.closeTo(n, 6)));
    expect(sheet().dimensions.slice(0, before.length)).toEqual(before);
    expect(await refusal(s, "drawing.dimension.addChain", { view, refs: [low, low], axis: "horizontal", place })).toBe("chainTooFew");
    expect(await refusal(s, "drawing.dimension.addChain", { view, refs: [low, high], axis: "horizontal", place: { ...place, side: "left" } })).toBe("chainPlace");
  });

  it("one part cannot be drawn apart", async () => {
    expect(await refusal(s, "drawing.sheet.addExploded", {})).toBe("nothingToExplode");
  });
});

describeUnless(skipUnlessNativeRelease, "an exploded view", () => {
  let on: OnEngine, s: Runs;
  beforeAll(async () => {
    on = await drawingOnEngine(part([80, 60, 20], [points(3, [[20, 30], [60, 30]]), hole("f30", 3, { throughAll: true, diameter: mm(8) }, 2), ...bolt(910, "b910", [20, 30], 4, 50), ...bolt(920, "b920", [60, 30], 4, 50)], [["b910", "f911"], ["b920", "f921"]]));
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
  }, 60_000);
  afterAll(() => on?.close());

  it("comes on a sheet of its own with its numbers and the list, in one step", async () => {
    const made = await step<{ sheet: string; view: string; unplaced: number[] }>(s, "drawing.sheet.addExploded", {});
    const { sheets, parts } = drawingIn(s), at = sheets.findIndex((x) => x.id === made.sheet);
    expect(sheets[at]!.views[0]).toMatchObject({ id: made.view, kind: "pictorial", explode: { amount: 1, guides: true } });
    expect(sheets[at + 1]).toMatchObject({ list: true });
    expect(parts).toHaveLength(2);
    expect(sheets[at]!.balloons).toHaveLength(2);
    expect(made.unplaced).toEqual([]);
    const drawn = (await on.drawings.sheetAhead(drawingIn(s), sheets[at]!)).pages[0]!;
    expect(drawn.marks.some((m) => m.owner.kind === "guide")).toBe(true);
    expect(drawn.warnings).toEqual([]);
    // A second one finds its list already there.
    await step(s, "drawing.sheet.addExploded", { amount: 0.5, guides: false });
    expect(drawingIn(s).sheets.filter((x) => x.list)).toHaveLength(1);
  });

  it("keeps its parts apart as far as it is told, leaves out one line, and comes together again", async () => {
    const view = drawingIn(s).sheets.flatMap((x) => x.views).find((v) => v.explode?.guides)!.id, now = () => drawingIn(s).sheets.flatMap((x) => x.views).find((v) => v.id === view)!.explode;
    await step(s, "drawing.view.setExplode", { view, explode: { amount: 0.4 } });
    expect(now()).toEqual({ amount: 0.4, guides: true });
    await step(s, "drawing.view.setExplode", { view, explode: { noGuide: [{ body: "b910" }] } });
    expect(now()).toMatchObject({ amount: 0.4, noGuide: [{ body: "b910" }] });
    await step(s, "drawing.view.setExplode", { view, explode: null });
    expect(now()).toBeUndefined();
  });

  it("goes on a sheet that is there, too", async () => {
    await step(s, "drawing.view.addExploded", { scale: { paper: 1, model: 2 } });
    expect(drawingIn(s).sheets[0]!.views.at(-1)).toMatchObject({ kind: "pictorial", explode: { amount: 1 }, scale: { paper: 1, model: 2 } });
  });
});

describeUnless(skipUnlessNativeRelease, "the scale of an exploded view", () => {
  const COUNT = 12, places = Array.from({ length: COUNT }, (_, i): [number, number] => [20 + 25 * (i % 6), i < 6 ? 25 : 75]);
  let on: OnEngine, s: Runs;
  const sheetWith = (view: string) => drawingIn(s).sheets.find((x) => x.views.some((v) => v.id === view))!;
  const drawn = async (view: string): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheetWith(view))).pages[0]!;
  const tight = (scene: SheetScene): string[] => scene.warnings.map((w) => w.kind).filter((k) => k === "doesNotFit" || k === "balloonsCrowded");
  const bigger = (scale: DrawingScale): DrawingScale => SCALES[SCALES.findIndex((x) => factorOf(x) === factorOf(scale)) - 1]!;

  beforeAll(async () => {
    on = await drawingOnEngine(part([170, 100, 20], places.flatMap(([x, y], i) => bolt(1000 + 10 * i, `b${1000 + 10 * i}`, [x, y], 4, 30 + 5 * i)), places.map((_, i) => [`b${1000 + 10 * i}`, `f${1001 + 10 * i}`] as const)));
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
  }, 60_000);
  afterAll(() => on?.close());

  let view = "";
  it("is the largest at which the view and all its numbers fit, however far the parts are apart", async () => {
    ({ view } = await step<{ view: string }>(s, "drawing.sheet.addExploded", {}));
    const ids = sheetWith(view).balloons!.map((b) => b.id).sort();
    expect(ids).toHaveLength(COUNT + 1);
    const scales: number[] = [];
    for (const amount of [1, 0.6, 0.3, 0.05]) {
      if (amount < 1) await step(s, "drawing.view.setExplode", { view, explode: { amount } });
      const scene = await drawn(view), sheet = sheetWith(view);
      expect(tight(scene)).toEqual([]);
      expect(sheet).not.toHaveProperty("scale");
      expect(sheet.balloons!.map((b) => b.id).sort()).toEqual(ids);
      // At the next larger one there is no room for a row of numbers on both sides of it.
      const larger = factorOf(bigger(scene.scale)) / factorOf(scene.scale), box = scene.views.get(view)!, { views: room } = roomOf(sheet.paper, sheet.landscape, 0, 0, { title: sheet.title });
      expect(Math.min(room.width - box.width * larger, room.height - box.height * larger)).toBeLessThan(2 * BALLOON_ROOM + 20);
      scales.push(factorOf(scene.scale));
    }
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    expect(scales.at(-1)!).toBeGreaterThan(scales[0]!);
  });

  it("leaves a number the user moved and a scale the user chose as they are", async () => {
    const [first, second] = sheetWith(view).balloons!;
    const place = { ...first!.place, offset: first!.place.offset + 3 };
    await step(s, "drawing.balloon.move", { balloon: first!.id, place });
    await step(s, "drawing.view.set", { view, scale: { paper: 1, model: 5 } });
    await step(s, "drawing.view.setExplode", { view, explode: { amount: 0.8 } });
    const now = new Map(sheetWith(view).balloons!.map((b) => [b.id, b]));
    expect(now.get(first!.id)!.place).toEqual(place);
    expect(now.get(second!.id)!.place).not.toEqual(second!.place);
    expect(sheetWith(view).views[0]!.scale).toEqual({ paper: 1, model: 5 });
  });

  it("does not change the scale of a sheet with other views, and says so where the room is short", async () => {
    await step(s, "drawing.setPaper", { sheet: drawingIn(s).sheets[0]!.id, paper: "custom", size: { width: 330, height: 240 } });
    await step(s, "drawing.view.addExploded", { sheet: drawingIn(s).sheets[0]!.id, amount: 0 });
    const pictorial = drawingIn(s).sheets[0]!.views.at(-1)!.id, { scale } = await drawn(pictorial);
    expect(await step(s, "drawing.view.setExplode", { view: pictorial, explode: { amount: 1 } })).toMatchObject({ scaleKept: true });
    expect((await drawn(pictorial)).scale).toEqual(scale);
    expect(await step(s, "drawing.view.setExplode", { view: pictorial, explode: { amount: 0.01 } })).not.toHaveProperty("scaleKept");
    expect((await drawn(pictorial)).scale).toEqual(scale);
  });
});
