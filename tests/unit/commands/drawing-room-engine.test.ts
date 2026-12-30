// What gives way to what on a sheet with the shapes of the real engine: numbers with a tolerance and the lines around them, the name and the line of a half section, and an
// arrow that shows how a view looks beside the text of a chamfer.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DrawingDimension, DrawingView } from "../../../app/src/document/types.ts";
import type { FlatPoint } from "../../../app/src/drawing/curves.ts";
import { apart, crossesBox, type Segment } from "../../../app/src/drawing/dimension.ts";
import { writeSheetDxf } from "../../../app/src/drawing/dxf/sheet/write.ts";
import type { SceneMark, SheetScene } from "../../../app/src/drawing/types.ts";
import { drawingOnEngine, type OnEngine } from "../drawing/blocks-engine.ts";
import { number, readSheet, text } from "../drawing/dxf-sheet-reader.ts";
import { deg, hole, m8, mm, part, points } from "../drawing/threaded-parts.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingIn, step, type Runs } from "./drawing-steps.ts";

let on: OnEngine, s: Runs;
const sheet = () => drawingIn(s).sheets[0]!;
const viewId = (kind: DrawingView["kind"]): string => sheet().views.find((v) => v.kind === kind)!.id;
const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(drawingIn(s), sheet())).pages[0]!;
const start = (doc: Parameters<typeof drawingOnEngine>[0], scale: object) => async () => {
  on = await drawingOnEngine(doc);
  s = { store: on.model.document, commands: on.model.commands };
  await on.run("drawing.create", {});
  await on.run("drawing.setScale", { id: drawingIn(s).id, scale });
};
const linesOf = (marks: readonly SceneMark[]): Segment[] => marks.flatMap((m) => (m.kind === "stroke" ? m.curves.flatMap((c): Segment[] => (c.kind === "line" ? [[c.start, c.end]] : [])) : []));
const ofOwner = (from: SheetScene, id: string) => from.marks.filter((m) => m.owner.kind === "dimension" && m.owner.id === id);
const saidBy = (from: SheetScene, id: string): string[] => from.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && m.owner.id === id && !m.owner.sign ? [m.text] : []));

describeUnless(skipUnlessNativeRelease, "numbers with a tolerance", () => {
  beforeAll(start(part([200, 120, 40], [
    points(3, [[40, 40], [80, 40]]), hole("f40", 3, { ...m8(16), depth: mm(20) }, 2),
    points(5, [[150, 60]]), hole("f60", 5, { holeType: "counterbore", counterboreDiameter: mm(15), counterboreDepth: mm(9), diameter: mm(9), throughAll: true }),
    points(7, [[60, 90], [110, 90]]), hole("f80", 7, { holeType: "countersink", diameter: mm(5), countersinkDiameter: mm(10), countersinkAngle: deg(90), throughAll: true }, 2),
  ]), { paper: 1, model: 2 }), 60_000);
  afterAll(() => on?.close());

  const TOLERANCES = [{ kind: "deviations", upper: 0.1, lower: -0.25 }, { kind: "fit", code: "h7", show: "both" }, { kind: "even", value: 0.05 }, { kind: "limits", upper: 0.2, lower: -0.1 }];
  const distances = (): DrawingDimension[] => sheet().dimensions.filter((d) => d.kind === "distance");

  it("move no other number, arrow or view: other lines are only interrupted", async () => {
    let gaps = 0;
    for (const [i, { id }] of distances().slice(0, 5).entries()) {
      const before = await scene();
      await step(s, "drawing.dimension.setTolerance", { dimension: id, tolerance: TOLERANCES[i % 4]! });
      const after = await scene();
      expect(after.views).toEqual(before.views);
      for (const d of sheet().dimensions) {
        if (d.id === id) continue;
        expect(after.dimensions.get(d.id)).toEqual(before.dimensions.get(d.id));
        const still = (from: SheetScene) => ofOwner(from, d.id).filter((m) => m.kind !== "stroke");
        expect(still(after)).toEqual(still(before));
        const old = linesOf(ofOwner(before, d.id)), now = linesOf(ofOwner(after, d.id));
        const covers = ([a, b]: Segment, p: FlatPoint) => Math.abs(Math.hypot(p.x - a.x, p.y - a.y) + Math.hypot(p.x - b.x, p.y - b.y) - Math.hypot(b.x - a.x, b.y - a.y)) < 1e-6;
        // A line may also come back where the plain number stood before.
        for (const line of now) expect(old.some((o) => covers(o, line[0]) || covers(o, line[1]) || covers(line, o[0]))).toBe(true);
        if (now.length !== old.length) gaps++;
      }
    }
    expect(gaps).toBeGreaterThan(0);
  });

  const nothingRunsThrough = (of: SheetScene): void => {
    expect(of.warnings.filter((w) => w.kind === "overlap")).toEqual([]);
    for (const [id, { box }] of of.dimensions)
      for (const d of sheet().dimensions) if (d.id !== id) expect(linesOf(ofOwner(of, d.id)).some((l) => crossesBox(l, box))).toBe(false);
  };

  it("no line of another dimension runs through one, in a file for other programs neither", async () => {
    const now = await scene();
    nothingRunsThrough(now);
    const dxf = writeSheetDxf(now);
    if (!dxf.ok) throw new Error(dxf.reason);
    const file = readSheet(dxf.bytes), pictures = file.entities.filter((e) => e.kind === "DIMENSION").map((e) => file.blocks.get(text(e, 2))!);
    expect(pictures).toHaveLength(now.measures!.length);
    const drawn = pictures.flatMap((b) => b.entities.filter((e) => e.kind === "LINE").map((e): Segment => [{ x: number(e, 10), y: now.height - number(e, 20) }, { x: number(e, 11), y: now.height - number(e, 21) }]));
    expect(drawn).toHaveLength(now.measures!.reduce((n, m) => n + linesOf(ofOwner(now, m.dimension)).length, 0));
    for (const m of now.measures!) {
      const { box } = now.dimensions.get(m.dimension)!, own = linesOf(ofOwner(now, m.dimension));
      const others = drawn.filter((l) => !own.some((o) => Math.hypot(o[0].x - l[0].x, o[0].y - l[0].y) + Math.hypot(o[1].x - l[1].x, o[1].y - l[1].y) < 1e-3));
      expect(others.some((l) => crossesBox(l, box))).toBe(false);
    }
  });

  it("the automatic dimensions made again leave them room and stay off them", async () => {
    const kept = sheet().dimensions.filter((d) => !d.automatic);
    await on.run("drawing.dimension.renew", { id: drawingIn(s).id });
    for (const d of kept) expect(sheet().dimensions).toContainEqual(d);
    expect(sheet().dimensions.some((d) => d.automatic)).toBe(true);
    nothingRunsThrough(await scene());
    // Every size is still there once.
    const said = distances().map((d) => `${d.view} ${d.axis} ${d.was}`);
    expect(new Set(said).size).toBe(said.length);
  });
});

describeUnless(skipUnlessNativeRelease, "a half section", () => {
  beforeAll(start(part([80, 60, 40], [points(3, [[15, 30], [65, 30]]), hole("f30", 3, { throughAll: true }, 2)]), { paper: 1, model: 1 }), 60_000);
  afterAll(() => on?.close());
  const lines = (of: SheetScene) => of.marks.filter((m) => m.owner.kind === "cutLine").length;

  it("through the middle needs no line on the other view, any other one has its line and its letters", async () => {
    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 30 }, { u: 90, v: 30 }] });
    const view = viewId("section");
    expect(saidBy(await scene(), view)).toEqual(["Section A–A"]);
    await step(s, "drawing.view.setHalf", { view, half: {} });
    let now = await scene();
    expect([saidBy(now, view), lines(now), now.cuts?.has(view) ?? false]).toEqual([["Half section"], 0, false]);
    // The axis beside the middle.
    await step(s, "drawing.view.setHalf", { view, half: { at: 15 } });
    now = await scene();
    expect(saidBy(now, view)).toEqual(["Half section A–A"]);
    expect(lines(now)).toBeGreaterThan(0);
    expect(now.cuts!.has(view)).toBe(true);
    await step(s, "drawing.view.remove", { view });
    // The line beside the middle of the other view.
    await step(s, "drawing.view.section", { view: viewId("top"), points: [{ u: -10, v: 20 }, { u: 90, v: 20 }] });
    await step(s, "drawing.view.setHalf", { view: viewId("section"), half: {} });
    now = await scene();
    expect(saidBy(now, viewId("section"))[0]).toMatch(/^Half section (\w)–\1$/);
    expect(lines(now)).toBeGreaterThan(0);
  });
});

describeUnless(skipUnlessNativeRelease, "the arrow of a view and the text of a chamfer on the same face", () => {
  const body = { body: "b900" }, SLOPE = "f40:chamfer:f2:end:l21";
  beforeAll(start(part([100, 60, 40], [
    { id: "f40", type: "chamfer", name: "Fase", component: "root", sets: [{ edges: [{ ...body, edge: "f2:end:l21" }], kind: "distanceAngle", distance: mm(40), angle: deg(35) }] },
  ]), { paper: 1, model: 1 }), 60_000);
  afterAll(() => on?.close());

  describe.each([["arrow first", ["auxiliary", "chamfer"]], ["text first", ["chamfer", "auxiliary"]]] as const)("%s", (_name, order) => {
    it("stand apart", async () => {
      const at = { view: viewId("front"), at: body, face: SLOPE };
      for (const what of order) await step(s, what === "auxiliary" ? "drawing.view.addAuxiliary" : "drawing.dimension.addChamfer", at);
      const now = await scene(), chamfer = sheet().dimensions.find((d) => d.kind === "chamfer")!;
      const arrow = linesOf(now.marks.filter((m) => m.owner.kind === "facing")), leader = linesOf(ofOwner(now, chamfer.id));
      expect([arrow.length, leader.length]).toEqual([1, 2]);
      for (const l of leader) expect(apart(l, arrow[0]!)).toBeGreaterThanOrEqual(3);
      expect(now.warnings.filter((w) => w.kind === "letterCrowded")).toEqual([]);
      await step(s, "drawing.dimension.delete", { dimension: chamfer.id });
      await step(s, "drawing.view.remove", { view: viewId("auxiliary") });
    });
  });
});
