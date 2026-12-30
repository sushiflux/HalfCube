// Coordinates in the place of the automatic dimensions that say the same, the deletion of a whole set, and the texts of lost holes beside the numbers in circles, with the
// shapes and lines of the real engine.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import type { DrawingDimension, DrawingHoleTable } from "../../../app/src/document/types.ts";
import { textBoxOf } from "../../../app/src/drawing/clear.ts";
import { boxesOverlap } from "../../../app/src/drawing/dimension.ts";
import type { SceneBox, SheetScene } from "../../../app/src/drawing/types.ts";
import { drawingOnEngine, type OnEngine } from "../drawing/blocks-engine.ts";
import { measure } from "../drawing/sheet-helpers.ts";
import { hole, mm, part, points } from "../drawing/threaded-parts.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingIn, refusal, step, type Runs } from "./drawing-steps.ts";

const at = { body: "b900" };
const edge = (name: string) => ({ kind: "edge", at, edge: name });
const rim = (point: string) => edge(`f31:hole:${point}:rim`);
const wall = (point: string) => ({ kind: "face", at, face: `f31:hole:${point}:wall` });
const corner = (name: string) => ({ kind: "vertex", at, vertex: name });
/** The corner at the lower left, and the edges that meet there. */
const CORNER = corner("f2:end:p20"), LEFT = edge("f2:end:l23"), FRONT = edge("f2:end:l20");
const HOLES = ["p40", "p41", "p42", "p43", "p44"];

describeUnless(skipUnlessNativeRelease, "sets of coordinates", () => {
  let on: OnEngine, s: Runs, top: string, fresh: ReturnType<Runs["store"]["getSnapshot"]>;
  const sheet = () => drawingIn(s).sheets[0]!;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!;
  interface Made { readonly dimensions: DrawingDimension[]; readonly replaced: number; readonly table?: DrawingHoleTable }
  const add = (more: object = {}): Promise<Made> => step<Made>(s, "drawing.dimension.addOrdinate", { view: top, origin: [CORNER], refs: HOLES.map(wall), replaceSame: true, ...more });
  /** Direction and value of the dimensions between two places in the view from above that are no coordinates. */
  const distances = (): string[] => sheet().dimensions.flatMap((d) => (d.view === top && d.kind === "distance" && !d.ordinate ? [`${d.axis} ${d.was}`] : [])).sort();
  const automatic = (axis: string, was: number) => sheet().dimensions.find((d) => d.view === top && d.axis === axis && d.was === was && !d.ordinate)!;
  const OUTER = ["horizontal 160", "vertical 100"];

  beforeAll(async () => {
    on = await drawingOnEngine(part([160, 100, 10], [points(4, [[50, 50], [80, 80], [80, 20], [110, 50], [135, 78]]), hole("f31", 4, { diameter: mm(8), throughAll: true }, 5)]));
    s = { store: on.model.document, commands: on.model.commands };
    await on.run("drawing.create", {});
    top = sheet().views.find((v) => v.kind === "top")!.id;
    fresh = s.store.getSnapshot();
  }, 60_000);
  beforeEach(async () => {
    s.store.load(fresh);
    await on.settled();
  });
  afterAll(() => on?.close());

  it("take the place of the automatic dimensions to the same holes, in one step", async () => {
    const all = distances(), front = sheet().dimensions.filter((d) => d.view !== top);
    expect(all).toHaveLength(10);
    const { dimensions, replaced } = await add();
    expect([replaced, distances(), dimensions.length]).toEqual([8, OUTER, 8]);
    expect(sheet().dimensions.filter((d) => d.view !== top)).toEqual(front);
    expect(sheet().dimensions.filter((d) => d.kind === "diameter")).toHaveLength(1);
    // They stand where they would stand had the others never been there: in the first row beyond the outer sizes, which have not moved.
    const place = sheet().dimensions.filter((d) => d.ordinate).map((d) => [d.axis, d.was, d.place]);
    s.store.load(fresh);
    for (const d of sheet().dimensions.filter((x) => x.view === top && x.kind === "distance" && x.was < 100)) await step(s, "drawing.dimension.delete", { dimension: d.id });
    await add({ replaceSame: false });
    expect(sheet().dimensions.filter((d) => d.ordinate).map((d) => [d.axis, d.was, d.place])).toEqual(place);
  });

  it("leave everything alone unless they are asked to", async () => {
    const before = sheet().dimensions, { replaced } = await add({ replaceSame: undefined });
    expect(replaced).toBe(0);
    expect(sheet().dimensions.slice(0, before.length)).toEqual(before);
  });

  it.each([["two edges", [LEFT, FRONT]], ["the corner below", [corner("f2:start:p20")]]] as const)("know the same origin by %s", async (_, origin) => {
    expect([(await add({ origin })).replaced, distances()]).toEqual([8, OUTER]);
  });

  it("another origin and holes that were not picked keep their dimensions", async () => {
    expect((await add({ origin: [corner("f2:end:p22")] })).replaced).toBe(0);
    s.store.load(fresh);
    // The automatic 80 to the right leads to the other hole at the same place, which was not picked.
    expect((await add({ refs: [rim("p41")] })).replaced).toBe(1);
    expect(distances()).toEqual(expect.arrayContaining([...OUTER, "horizontal 80", "horizontal 50", "vertical 50", "vertical 20", "horizontal 110"]));
    expect(distances()).not.toContain("vertical 80");
  });

  it("what the user moved, gave a tolerance or a text, or has not accepted yet stays", async () => {
    await step(s, "drawing.dimension.move", { dimension: automatic("horizontal", 50).id, place: { kind: "row", side: "above", row: 2 } });
    await step(s, "drawing.dimension.setTolerance", { dimension: automatic("horizontal", 110).id, tolerance: { kind: "deviations", upper: 0.1, lower: -0.1 } });
    await step(s, "drawing.dimension.set", { dimension: automatic("vertical", 20).id, after: "neu" });
    s.store.load({ ...s.store.getSnapshot(), drawings: [{ ...drawingIn(s), sheets: [{ ...sheet(), dimensions: sheet().dimensions.map((d) => (d.id === automatic("horizontal", 135).id ? { ...d, was: 134 } : d)) }] }] });
    await on.settled();
    expect((await add()).replaced).toBe(4);
    expect(distances()).toEqual([...OUTER, "horizontal 110", "horizontal 134", "horizontal 50", "vertical 20"].sort());
  });

  it("with a table, and a table alone, replace the same", async () => {
    const both = await add({ table: true });
    expect([both.replaced, both.table!.holes.length, distances()]).toEqual([8, 5, OUTER]);
    s.store.load(fresh);
    const alone = await step<{ replaced: number }>(s, "drawing.holeTable.add", { view: top, origin: [CORNER], refs: HOLES.map(wall), replaceSame: true });
    expect([alone.replaced, distances()]).toEqual([8, OUTER]);
    s.store.load(fresh);
    expect(await step<{ replaced: number }>(s, "drawing.holeTable.add", { view: top, origin: [CORNER], refs: HOLES.map(wall) })).toMatchObject({ replaced: 0 });
  });

  it.each([["a corner", [CORNER]], ["two edges", [LEFT, FRONT]]] as const)("a set counted from %s goes in one step and leaves another origin and the table", async (_, origin) => {
    const { dimensions } = await add({ origin, table: true }), other = await add({ origin: [corner("f2:end:p22")], refs: [wall("p40"), wall("p44")] }), left = sheet().dimensions.length;
    expect(await step(s, "drawing.dimension.delete", { dimension: dimensions[3]!.id, set: true })).toMatchObject({ removed: dimensions.length });
    expect(sheet().dimensions).toHaveLength(left - dimensions.length);
    expect(sheet().dimensions.filter((d) => d.ordinate).map((d) => d.id)).toEqual(other.dimensions.map((d) => d.id));
    expect(sheet().holeTables).toHaveLength(1);
    expect(await step(s, "drawing.dimension.delete", { dimension: other.dimensions[0]!.id })).toMatchObject({ removed: 1 });
    expect(await refusal(s, "drawing.dimension.delete", { dimension: automatic("horizontal", 160).id, set: true })).toBe("notOrdinate");
  });

  it("two sets in one view each have their 0 at their own origin", async () => {
    const zeros = (now: SheetScene, ids: readonly string[]) => {
      const { x, y } = now.views.get(top)!;
      return now.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "dimension" && ids.includes(m.owner.id) ? m.curves : [])).flatMap((c) => (c.kind === "circle" ? [[Math.round(c.center.x - x), Math.round(c.center.y - y)]] : []));
    };
    const far = [edge("f2:end:l21"), edge("f2:end:l22")];
    const alone = await add({ origin: far, replaceSame: false }), at0 = zeros(await scene(), alone.dimensions.map((d) => d.id));
    expect(at0).toHaveLength(1);
    s.store.load(fresh);
    await on.settled();
    const first = await add({ replaceSame: false }), second = await add({ origin: far, replaceSame: false }), now = await scene();
    expect(zeros(now, second.dimensions.map((d) => d.id))).toEqual(at0);
    expect(zeros(now, first.dimensions.map((d) => d.id))).toHaveLength(1);
    expect(zeros(now, first.dimensions.map((d) => d.id))).not.toEqual(at0);
  });

  it("a number moved onto the 0 of its set is said once, not as one that lies on itself", async () => {
    // The hole lies 2 mm above the one it is counted from, so close to the view there is no room for both numbers.
    const { dimensions } = await add({ origin: [rim("p44")], refs: [wall("p41")], replaceSame: false }), { id, place } = dimensions.find((d) => d.axis === "vertical")!;
    const overlaps = async () => (await scene()).warnings.flatMap((w) => (w.kind === "overlap" && w.dimensions.includes(id) ? [w.dimensions] : []));
    expect(await overlaps()).toEqual([]);
    await step(s, "drawing.dimension.move", { dimension: id, place: { kind: "line", side: (place as { side: string }).side, offset: 4 } });
    expect(await overlaps()).toContainEqual([id]);
    expect(await overlaps()).not.toContainEqual([id, id]);
  });

  const circles = ({ marks }: SheetScene): SceneBox[] => marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "holeTable" ? m.curves : [])).flatMap((c) => (c.kind === "circle" ? [{ x: c.center.x - c.radius, y: c.center.y - c.radius, width: 2 * c.radius, height: 2 * c.radius }] : []));
  const without = async (...gone: string[]) => {
    const doc = s.store.getSnapshot();
    s.store.load({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f31" && f.type === "hole" && f.placement.kind === "points" ? { ...f, placement: { ...f.placement, points: f.placement.points.filter((p) => p.kind !== "sketchPoint" || !gone.includes(p.point)) } } : f)) });
    await on.settled();
  };
  const words = (now: SheetScene, id: string): { x: number; y: number; box: SceneBox }[] => now.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "dimension" && m.owner.id === id ? [{ ...m.at, box: textBoxOf(m, measure) }] : []));

  it.each([["one of the others", ["p41"], true], ["the one it points at", ["p40"], false], ["all but one", ["p40", "p41", "p42", "p43"], false]] as const)("the text of a hole that lost %s stands on no number", async (_, gone, stays) => {
    await add({ table: true });
    const id = sheet().dimensions.find((d) => d.kind === "diameter")!.id, before = words(await scene(), id)[0]!, view = (await scene()).views.get(top)!;
    await without(...gone);
    const now = await scene(), [text] = words(now, id), box = now.views.get(top)!;
    expect(now.dimensions.get(id)!.state).toBe("lost");
    expect(now.marks.filter((m) => m.owner.kind === "dimension" && m.owner.id === id).every((m) => m.screenOnly)).toBe(true);
    expect(circles(now).filter((c) => boxesOverlap(c, text!.box, 0))).toEqual([]);
    expect(now.dimensions.get(id)!.box.x).toBeLessThanOrEqual(text!.box.x);
    const moved = Math.hypot(text!.x - before.x - (box.x - view.x), text!.y - before.y - (box.y - view.y));
    expect(moved < 1e-6 || !stays).toBe(true);
  });

  it("a coordinate that lost its hole is attached to another one and still counts from the corner", async () => {
    const { dimensions } = await add({ replaceSame: false }), { id } = dimensions.find((d) => d.axis === "horizontal" && d.was === 50)!;
    await without("p40");
    expect((await scene()).dimensions.get(id)!.state).toBe("lost");
    await step(s, "drawing.dimension.reattach", { dimension: id, a: CORNER, b: wall("p43") });
    expect((await scene()).dimensions.get(id)).toMatchObject({ state: "ok", value: 110 });
    expect(sheet().dimensions.find((d) => d.id === id)).toMatchObject({ ordinate: true, was: 110 });
  });

  it("a lost text whose own place is not known any more makes way for a number, which stays", async () => {
    await add({ table: true });
    const id = sheet().dimensions.find((d) => d.kind === "diameter")!.id;
    await without("p40");
    const before = await scene(), box = before.views.get(top)!, number = circles(before).at(-2)!;
    // Shown from the middle of the view, the text would begin in the circle.
    await step(s, "drawing.dimension.move", { dimension: id, place: { kind: "leader", to: { x: number.x + 2 - box.x - box.width / 2, y: number.y + 8 - box.y - box.height / 2 } } });
    const now = await scene(), [text] = words(now, id);
    expect(circles(now)).toEqual(circles(before));
    expect(circles(now).filter((c) => boxesOverlap(c, text!.box, 0))).toEqual([]);
    expect(boxesOverlap(now.dimensions.get(id)!.box, text!.box, 0)).toBe(true);
    expect(Math.hypot(text!.x - number.x, text!.y - number.y)).toBeLessThan(40);
  });
});
