// The commands for ordinate dimensions, tables of holes, pitch circles, signs of the table of changes, filled views and sections with a bend, with the shapes and lines of
// the real engine.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DrawingCentre, DrawingDimension, DrawingHoleTable, DrawingRevisionMark, DrawingView } from "../../../app/src/document/types.ts";
import { dxfOfView } from "../../../app/src/drawing/dxf/view.ts";
import type { SheetScene, ShadePicture } from "../../../app/src/drawing/types.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { sheetNotices } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import { drawingOnEngine, type OnEngine } from "../drawing/blocks-engine.ts";
import { hole, m8, mm, part, points } from "../drawing/threaded-parts.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingIn, refusal, step, type Runs } from "./drawing-steps.ts";

const body = { body: "b900" };
const wall = (feature: string, point: string) => ({ kind: "face", at: body, face: `${feature}:hole:${point}:wall` });
const side = (edge: string) => ({ kind: "edge", at: body, edge: `f2:end:${edge}` });
const LEFT = side("l23"), FRONT = side("l20");
/** Six holes on a circle around the middle, two threads at the corners and one hole in the middle. */
const ROUND = ["p40", "p41", "p42", "p43", "p44", "p45"].map((p) => wall("f31", p));
const CORNERS = ["p30", "p31"].map((p) => wall("f30", p));
const MIDDLE = wall("f32", "p50");
const onCircle = [0, 1, 2, 3, 4, 5].map((i) => [60 + 25 * Math.cos((i * Math.PI) / 3), 45 + 25 * Math.sin((i * Math.PI) / 3)] as const);

describeUnless(skipUnlessNativeRelease, "places counted from an origin, signs, filling and bend", () => {
  let on: OnEngine, s: Runs;
  const sheet = () => drawingIn(s).sheets[0]!;
  const viewId = (kind: DrawingView["kind"]): string => sheet().views.find((v) => v.kind === kind)!.id;
  const viewOf = (id: string): DrawingView => sheet().views.find((v) => v.id === id)!;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!;

  beforeAll(async () => {
    on = await drawingOnEngine(part([120, 90, 25], [
      points(3, [[15, 15], [105, 15]]), hole("f30", 3, { ...m8(14), depth: mm(18) }, 2),
      points(4, onCircle), hole("f31", 4, { diameter: mm(7), throughAll: true }, 6),
      points(5, [[60, 45]]), hole("f32", 5, { diameter: mm(16), throughAll: true }),
    ]));
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
  }, 60_000);
  afterAll(() => on?.close());

  it("ordinates stand in one row beside everything that is there, with a table of the same holes", async () => {
    const view = viewId("top"), before = await scene();
    const made = await step<{ dimensions: DrawingDimension[]; skipped: number[]; table: DrawingHoleTable }>(s, "drawing.dimension.addOrdinate", { view, origin: [LEFT, FRONT], refs: [...CORNERS, MIDDLE, CORNERS[0]], table: true });
    // The hole that was named twice counts once, and one distance per direction is enough.
    expect(made.dimensions.map((d) => [d.axis, d.was])).toEqual([["horizontal", 15], ["horizontal", 60], ["horizontal", 105], ["vertical", 15], ["vertical", 45]]);
    expect(made.skipped).toEqual([3]);
    expect(new Set(made.dimensions.map((d) => d.axis + JSON.stringify(d.place))).size).toBe(2);
    expect(made.table.holes.map((h) => [h.number, h.was])).toEqual([[1, { x: 15, y: 15 }], [2, { x: 105, y: 15 }], [3, { x: 60, y: 45 }]]);
    const after = await scene(), words = after.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "holeTable" ? [m.text] : []));
    expect(words).toEqual(expect.arrayContaining(["M8 – 14 deep, tap hole 18 deep", "⌀16 through"]));
    expect(after.warnings).toEqual([]);
    // Nothing that was there has moved.
    for (const [id, { box }] of before.dimensions) expect(after.dimensions.get(id)!.box).toEqual(box);
  });

  it("says why there are no ordinates", async () => {
    const view = viewId("top"), base = { view, origin: [LEFT, FRONT], refs: [MIDDLE] };
    expect(await refusal(s, "drawing.dimension.addOrdinate", { ...base, origin: [LEFT] })).toBe("ordinateOrigin");
    expect(await refusal(s, "drawing.dimension.addOrdinate", { ...base, refs: [LEFT] })).toBe("ordinateNotHole");
    expect(await refusal(s, "drawing.dimension.addOrdinate", { ...base, origin: [MIDDLE] })).toBe("ordinateNothing");
    expect(await refusal(s, "drawing.dimension.addOrdinate", { ...base, table: true })).toBe("holeTableThere");
    expect(await refusal(s, "drawing.dimension.addOrdinate", { ...base, view: viewId("front"), origin: [LEFT] })).toBe("ordinateNotHole");
    expect(await refusal(s, "drawing.holeTable.add", base)).toBe("holeTableThere");
  });

  it("an ordinate keeps to its row", async () => {
    const ordinate = sheet().dimensions.find((d) => d.ordinate)!;
    expect(await refusal(s, "drawing.dimension.set", { dimension: ordinate.id, axis: "vertical" })).toBe("ordinateFixed");
    await step(s, "drawing.dimension.move", { dimension: ordinate.id, place: { kind: "row", side: "above", row: 1 } });
    expect(sheet().dimensions.find((d) => d.id === ordinate.id)!.place).toEqual({ kind: "row", side: "above", row: 1 });
  });

  it("a table is moved, accepted, loses a row without new numbers, and goes with its last one", async () => {
    const table = sheet().holeTables![0]!.id, now = () => sheet().holeTables?.[0];
    await step(s, "drawing.holeTable.move", { table, to: { x: 200, y: 150 } });
    expect(now()!.place).toEqual({ x: 200, y: 150 });
    expect(await on.run("drawing.holeTable.confirm", { id: drawingIn(s).id, table })).toMatchObject({ changed: false, confirmed: 0 });
    await step(s, "drawing.holeTable.removeRow", { table, number: 2 });
    expect(now()!.holes.map((h) => h.number)).toEqual([1, 3]);
    expect(await refusal(s, "drawing.holeTable.removeRow", { table, number: 2 })).toBe("not_found");
    expect(await refusal(s, "drawing.holeTable.confirm", { table, number: 2 })).toBe("not_found");
    await step(s, "drawing.holeTable.removeRow", { table, number: 1 });
    await step(s, "drawing.holeTable.removeRow", { table, number: 3 });
    expect(sheet()).not.toHaveProperty("holeTables");
    // The side of the whole part is no origin for a table.
    expect(await refusal(s, "drawing.holeTable.add", { view: viewId("top"), origin: [{ kind: "extent", axis: "x", end: "low" }, FRONT], refs: [MIDDLE] })).toBe("ordinateOrigin");
    const added = await step<{ table: DrawingHoleTable }>(s, "drawing.holeTable.add", { view: viewId("top"), origin: [LEFT, FRONT], refs: ROUND.slice(0, 2), place: { x: 210, y: 160 } });
    expect(added.table.place).toEqual({ x: 210, y: 160 });
  });

  it("a hole that moved is yellow until it is accepted, one that is gone is not on paper", async () => {
    const table = sheet().holeTables![0]!.id, store = on.model.document, kept = store.getSnapshot();
    const change = async (edit: (doc: typeof kept) => unknown) => {
      store.load(edit(kept) as typeof kept);
      await on.settled();
    };
    const moved = (x: number) => (doc: typeof kept) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f4" && f.type === "sketch" ? { ...f, sketch: { ...f.sketch, points: f.sketch.points.map((p) => (p.id === "p40" ? { ...p, x } : p)) } } : f)) });
    await change(moved(88));
    expect((await scene()).warnings).toContainEqual({ kind: "holeRowChanged", table, number: 1 });
    expect(await step(s, "drawing.holeTable.confirm", { table, number: 1 })).toMatchObject({ confirmed: 1 });
    expect((await scene()).warnings.filter((w) => w.kind === "holeRowChanged")).toEqual([]);
    expect(sheet().holeTables![0]!.holes[0]!.was).toEqual({ x: 88, y: 45 });

    await change((doc) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f31" && f.type === "hole" && f.placement.kind === "points" ? { ...f, placement: { ...f.placement, points: f.placement.points.slice(1) } } : f)) }));
    const lost = await scene(), german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
    expect(sheetNotices(german, lost, (v) => v)).toContainEqual({ id: "holeRowLost", tone: "error", text: "Lochtabelle: Bohrung 1 gibt es nicht mehr. Sie fehlt auf dem Papier." });
    expect(lost.warnings).toContainEqual({ kind: "holeRowLost", table, number: 1 });
    expect(lost.marks.filter((m) => m.owner.kind === "holeTable" && m.owner.number === 1).every((m) => m.screenOnly)).toBe(true);
    expect(await refusal(s, "drawing.holeTable.confirm", { table, number: 1 })).toBe("lost");
    await change((doc) => doc);
    await step(s, "drawing.holeTable.delete", { table });
  });

  it("a pitch circle runs through the holes that were picked, once", async () => {
    const view = viewId("top"), [a, ...more] = ROUND;
    const { centre } = await step<{ centre: DrawingCentre }>(s, "drawing.centre.add", { view, a, more });
    expect(centre.more).toHaveLength(5);
    expect((await scene()).marks.some((m) => m.kind === "stroke" && m.owner.kind === "centre" && m.owner.id === centre.id)).toBe(true);
    expect(await refusal(s, "drawing.centre.add", { view, a, more })).toBe("centreThere");
    expect(await refusal(s, "drawing.centre.add", { view, a, more: more.slice(0, 1) })).toBe("pitchTooFew");
    expect(await refusal(s, "drawing.centre.add", { view, a, more: [more[0], CORNERS[0], more[1]] })).toBe("notOnCircle");
    expect(await refusal(s, "drawing.centre.add", { view, a, b: more[0], more })).toBe("invalid_params");
  });

  it("a sign names a row of the table of changes, moves with its view and goes with its row", async () => {
    expect(await refusal(s, "drawing.revisionMark.add", { at: { x: 100, y: 100 } })).toBe("noRevision");
    await step(s, "drawing.revision.add", { mark: "A", text: "Neu" });
    await step(s, "drawing.revision.add", { mark: "B", text: "Dicke" });
    const box = (await scene()).views.get(viewId("top"))!, at = { x: box.x + 20, y: box.y + 10 };
    const { mark } = await step<{ mark: DrawingRevisionMark }>(s, "drawing.revisionMark.add", { at });
    expect(mark.view).toBe(viewId("top"));
    // The newest row, which has got an id for it.
    expect(drawingIn(s).revisions!.map((r) => r.id)).toEqual([undefined, mark.revision]);
    await step(s, "drawing.revisionMark.set", { mark: mark.id, row: 0 });
    expect(sheet().revisionMarks).toEqual([{ ...mark, revision: drawingIn(s).revisions![0]!.id }]);
    await step(s, "drawing.revisionMark.set", { mark: mark.id, at: { x: 15, y: 15 } });
    expect(sheet().revisionMarks![0]).not.toHaveProperty("view");
    expect(await refusal(s, "drawing.revisionMark.set", { mark: mark.id, row: 7 })).toBe("not_found");
    await step(s, "drawing.revision.delete", { row: 0 });
    expect(sheet()).not.toHaveProperty("revisionMarks");
    const again = await step<{ mark: DrawingRevisionMark }>(s, "drawing.revisionMark.add", { at });
    await step(s, "drawing.revisionMark.delete", { mark: again.mark.id });
    expect(sheet()).not.toHaveProperty("revisionMarks");
  });

  it("only a pictorial view is filled, and its lines stay the same", async () => {
    await step(s, "drawing.view.add", { kind: "pictorial" });
    const view = viewId("pictorial"), lines = (sc: SheetScene) => sc.marks.filter((m) => m.kind === "stroke");
    const plain = lines(await scene());
    expect(await refusal(s, "drawing.view.set", { view: viewId("top"), shaded: true })).toBe("shadedKind");
    await step(s, "drawing.view.set", { view, shaded: true });
    const held = new Map<string, ShadePicture>(), filled = (await on.drawings.sheetAhead(drawingIn(s), sheet(), undefined, held)).pages[0]!;
    const raster = filled.marks.find((m) => m.kind === "raster")!;
    expect(held.get(raster.key)!.rgb.some((c) => c !== 255)).toBe(true);
    expect(lines(filled)).toEqual(plain);
    await step(s, "drawing.view.set", { view, shaded: false });
    expect(viewOf(view)).not.toHaveProperty("shaded");
  });

  it("a section turns off at the middle and follows the hole it runs to; no dimension reaches over the bend", async () => {
    const top = viewId("top"), middle = { u: 60, v: 45 }, points = [{ u: -10, v: 45 }, middle, { u: 72.5, v: 45 + 25 * Math.sin(Math.PI / 3) }];
    expect(await refusal(s, "drawing.view.section", { view: top, points, bend: true, half: true })).toBe("bendBlocked");
    expect(await refusal(s, "drawing.view.section", { view: top, points: points.slice(0, 2), bend: true })).toBe("invalid_params");
    expect(await refusal(s, "drawing.view.section", { view: top, points: [points[0], middle, { u: 100, v: 45.1 }], bend: true })).toBe("bendStraight");
    expect(await refusal(s, "drawing.view.section", { view: top, points, toHold: ROUND[1] })).toBe("invalid_params");
    const { view } = await step<{ view: string }>(s, "drawing.view.section", { view: top, points, bend: true, bendHold: MIDDLE, toHold: ROUND[1] });
    expect(viewOf(view).cut!.bend).toMatchObject({ at: 60, hold: { anchor: MIDDLE }, toHold: { anchor: ROUND[1] } });

    const row = { kind: "row", side: "below", row: 0 }, distance = (a: object, b: object) => ({ view, kind: "distance", a, b, axis: "horizontal", place: row });
    const across = await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.add", distance(MIDDLE, ROUND[1]!));
    // Its true length, not the one seen from the side.
    expect(across.dimension).toMatchObject({ was: expect.closeTo(25, 6) as number, arm: "second" });
    expect(await refusal(s, "drawing.dimension.add", distance(ROUND[3]!, ROUND[1]!))).toBe("overBend");
    expect((await step<{ dimension: DrawingDimension }>(s, "drawing.dimension.add", distance(ROUND[3]!, MIDDLE))).dimension).not.toHaveProperty("arm");

    expect(await refusal(s, "drawing.view.detail", { view, centre: middle, radius: 5 })).toBe("notWithBend");
    expect(await refusal(s, "drawing.view.shorten", { view, keep: { axis: "horizontal", low: 10, high: 10 } })).toBe("notWithBend");
    expect(await refusal(s, "drawing.view.setHalf", { view, half: {} })).toBe("notWithBend");
    expect(await refusal(s, "drawing.holeTable.add", { view, origin: [LEFT, FRONT], refs: [MIDDLE] })).toBe("holeTableOnBend");
    expect(await refusal(s, "drawing.view.editSection", { view, turn: { to: { u: 60.0001, v: 45 } } })).toBe("bendNear");
    expect(await refusal(s, "drawing.view.editSection", { view, start: 80 })).toBe("bendStart");
    expect(await refusal(s, "drawing.view.editSection", { view, end: 100 })).toBe("invalid_params");

    // Two cuts beside each other are no outline a machine could cut out.
    const { input, pages } = await on.drawings.sheetAhead(drawingIn(s), sheet());
    expect(dxfOfView(input, pages[0]!, view)).toEqual({ ok: false, reason: "bent" });

    // What lets go of its hole stays where it is seen.
    await step(s, "drawing.view.editSection", { view, turn: { toHold: null, end: 30 } });
    expect(viewOf(view).cut!.bend).toMatchObject({ end: 30, hold: { anchor: MIDDLE } });
    expect(viewOf(view).cut!.bend).not.toHaveProperty("toHold");
    const straight = await step<{ removedDimensions: number }>(s, "drawing.view.editSection", { view, bend: false });
    expect(straight.removedDimensions).toBe(1);
    expect(viewOf(view).cut).not.toHaveProperty("bend");
    await step(s, "drawing.view.editSection", { view, points, bend: true });
    expect(viewOf(view).cut).toHaveProperty("bend");
  });

  it("a bend is moved only so far that both parts of the line still run through the part", async () => {
    const top = viewId("top"), points = [{ u: -10, v: 45 }, { u: 60, v: 45 }, { u: 60, v: 100 }];
    const { view } = await step<{ view: string }>(s, "drawing.view.section", { view: top, points, bend: true });
    // Before the left edge nothing is left of the first part, beyond the right one and upwards nothing of the second.
    expect(await refusal(s, "drawing.view.editSection", { view, turn: { at: -5 } })).toBe("badLine");
    expect(await refusal(s, "drawing.view.editSection", { view, move: { leg: 0, at: 95 } })).toBe("badLine");
    expect(await refusal(s, "drawing.view.editSection", { view, turn: { at: 130, to: { u: 130, v: 100 } } })).toBe("badLine");
    await step(s, "drawing.view.editSection", { view, turn: { at: 100, to: { u: 100, v: 100 } } });
    expect(viewOf(view).cut!.bend).toMatchObject({ at: 100, to: { u: 100, v: 100 } });
    // A line the part has moved away from can still be changed and brought back.
    s.store.load({ ...s.store.getSnapshot(), drawings: [{ ...drawingIn(s), sheets: [{ ...sheet(), views: sheet().views.map((v) => (v.id === view ? { ...v, cut: { ...v.cut!, bend: { at: 130, to: { u: 130, v: 100 } } } } : v)) }] }] });
    await on.settled();
    await step(s, "drawing.view.editSection", { view, turn: { end: 20 } });
    await step(s, "drawing.view.editSection", { view, turn: { at: 80 } });
    expect(viewOf(view).cut!.bend).toMatchObject({ at: 80, end: 20 });
    await step(s, "drawing.view.remove", { view });
  });

  it("signs and tables go with their view", async () => {
    const view = viewId("top"), box = (await scene()).views.get(view)!;
    await step(s, "drawing.holeTable.add", { view, origin: [LEFT, FRONT], refs: [MIDDLE] });
    await step(s, "drawing.revisionMark.add", { at: { x: box.x + 5, y: box.y + 5 } });
    await step(s, "drawing.view.remove", { view });
    expect(sheet()).not.toHaveProperty("holeTables");
    expect(sheet()).not.toHaveProperty("revisionMarks");
  });
});
