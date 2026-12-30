// Diameters in sections whose cutting line is moved or turned away from their hole, and the name of a section below such dimensions, with the shapes and lines of the real
// engine.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { textBoxOf } from "../../../app/src/drawing/clear.ts";
import { boxesOverlap } from "../../../app/src/drawing/dimension.ts";
import { frameOf } from "../../../app/src/drawing/paper.ts";
import type { SceneBox, SheetScene } from "../../../app/src/drawing/types.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingOnEngine, type OnEngine } from "./blocks-engine.ts";
import { measure } from "./sheet-helpers.ts";
import { hole, mm, part, points } from "./threaded-parts.ts";

const at = { body: "b900" };
const wall = (feature: string, point: string) => ({ kind: "face", at, face: `${feature}:hole:${point}:wall` });
const rim = (feature: string, point: string) => ({ kind: "edge", at, edge: `${feature}:hole:${point}:rim` });
const UP = { kind: "leader", to: { x: 12, y: -12 } };

describeUnless(skipUnlessNativeRelease, "diameters in sections", () => {
  let on: OnEngine, id: string, top: string, fresh: ReturnType<OnEngine["model"]["document"]["getSnapshot"]>;
  const sheet = () => on.drawing().sheets[0]!;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(on.drawing(), sheet())).pages[0]!;
  const run = <T>(command: string, params: object): Promise<T> => on.run<T>(command, { id, ...params });
  const cut = async (places: readonly (readonly [number, number])[], more: object = {}): Promise<string> =>
    (await run<{ view: string }>("drawing.view.section", { view: top, points: places.map(([u, v]) => ({ u, v })), ...more })).view;
  const straight = (more?: object) => cut([[-5, 45], [125, 45]], more);
  const diameter = async (view: string, a: object, more: object = {}): Promise<string> =>
    (await run<{ dimension: { id: string } }>("drawing.dimension.add", { view, kind: "diameter", a, place: UP, ...more })).dimension.id;
  const moveTo = (view: string, place: number) => run("drawing.view.editSection", { view, move: { leg: 0, at: place } });
  /** What a dimension is on the sheet, and whether anything of it goes to the output. */
  const read = async (dimension: string) => {
    const { dimensions, warnings, marks } = await scene();
    return {
      state: dimensions.get(dimension)!.state,
      printed: marks.some((m) => m.owner.kind === "dimension" && m.owner.id === dimension && !m.screenOnly),
      warned: warnings.some((w) => w.kind === "dimensionLost" && w.dimension === dimension),
    };
  };
  const name = (s: SheetScene, view: string): SceneBox => s.marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "view" && m.owner.id === view ? [textBoxOf(m, measure)] : []))[0]!;
  const SHOWN = { state: "ok", printed: true, warned: false }, GONE = { state: "lost", printed: false, warned: true };

  beforeAll(async () => {
    // Two equal holes behind each other as the section looks (p41, p43), one in the middle and one with a counterbore that no line below meets.
    on = await drawingOnEngine(part([120, 90, 25], [
      points(4, [[85, 45], [35, 45], [85, 75], [35, 70]]), hole("f31", 4, { diameter: mm(7), throughAll: true }, 4),
      points(5, [[60, 45]]), hole("f32", 5, { diameter: mm(16), throughAll: true }),
      points(6, [[60, 75]]), hole("f33", 6, { holeType: "counterbore", counterboreDiameter: mm(15), counterboreDepth: mm(9), diameter: mm(9), throughAll: true }),
    ]));
    await on.run("drawing.create", {});
    id = on.drawing().id;
    top = sheet().views.find((v) => v.kind === "top")!.id;
    fresh = on.model.document.getSnapshot();
  }, 60_000);
  beforeEach(async () => {
    on.model.document.load(fresh);
    await on.settled();
  });
  afterAll(() => on?.close());

  it.each([["wall", wall("f31", "p41")], ["edge", rim("f31", "p41")]] as const)("a straight line moved away from the hole loses its diameter, moved back has it again (%s)", async (_, a) => {
    const view = await straight(), d = await diameter(view, a), before = await scene();
    expect(await read(d)).toEqual(SHOWN);
    // Between the holes, and through the equal hole behind it: that one is never taken instead.
    for (const place of [55, 70]) {
      await moveTo(view, place);
      expect([place, await read(d)]).toEqual([place, GONE]);
    }
    await moveTo(view, 45);
    expect(await read(d)).toEqual(SHOWN);
    expect((await scene()).marks).toEqual(before.marks);
  });

  it("a hole behind the cut face counts where the section shows its hidden edges", async () => {
    const view = await straight(), d = await diameter(view, wall("f31", "p41"));
    await moveTo(view, 30);
    expect(await read(d)).toEqual(GONE);
    await run("drawing.view.set", { view, hidden: true });
    expect(await read(d)).toEqual(SHOWN);
  });

  it("a bend turned away from the hole loses its diameter, turned back has it again", async () => {
    const view = await cut([[-5, 45], [60, 45], [85, 75]], { bend: true });
    const d = await diameter(view, wall("f31", "p42"), { arm: "second" }), first = await diameter(view, wall("f31", "p41"));
    expect([await read(d), await read(first)]).toEqual([SHOWN, SHOWN]);
    await run("drawing.view.editSection", { view, turn: { to: { u: 125, v: 50 } } });
    expect([await read(d), await read(first)]).toEqual([GONE, SHOWN]);
    await run("drawing.view.editSection", { view, turn: { to: { u: 85, v: 75 } } });
    expect(await read(d)).toEqual(SHOWN);
  });

  it("holes that a section shows from above or beside the middle keep their diameters", async () => {
    const view = await straight(), beside = await diameter(view, wall("f31", "p40")), edge = await diameter(view, rim("f32", "p50"));
    await moveTo(view, 46.5);
    expect([await read(beside), await read(edge)]).toEqual([SHOWN, SHOWN]);
    const front = sheet().views.find((v) => v.kind === "front")!.id;
    const level = (await run<{ view: string }>("drawing.view.section", { view: front, points: [{ u: -5, v: 12 }, { u: 125, v: 12 }] })).view;
    // Of the counterbore only the narrow part is left below the line; the rims of the holes are cut away, their walls are not.
    for (const a of [wall("f31", "p43"), rim("f31", "p43"), wall("f33", "p60")]) expect(await read(await diameter(level, a))).toEqual(SHOWN);
  });

  it("a detail of the section goes with it", async () => {
    const view = await straight();
    const detail = (await run<{ view: string }>("drawing.view.detail", { view, centre: { u: 35, v: 12 }, radius: 12 })).view, d = await diameter(detail, wall("f31", "p41"));
    expect(await read(d)).toEqual(SHOWN);
    await moveTo(view, 55);
    expect(await read(d)).toEqual(GONE);
  });

  it("a diameter of a hole the section does not show is refused, and the count of a 4x stays when its first hole is picked again", async () => {
    const view = await straight(), add = (a: object) => on.model.commands.run("drawing.dimension.add", { id, view, kind: "diameter", a, place: UP });
    expect(await add(wall("f33", "p60"))).toMatchObject({ ok: false, error: { details: { drawing: "symbolNoLine" } } });
    const d = await diameter(view, wall("f31", "p41"), { more: ["p40", "p42", "p43"].map((p) => wall("f31", p)) });
    await run("drawing.dimension.reattach", { dimension: d, a: wall("f31", "p40") });
    expect(sheet().dimensions.find((x) => x.id === d)!.more).toHaveLength(3);
  });

  it.each([["straight", [[-5, 45], [125, 45]], {}], ["bent", [[-5, 45], [60, 45], [90, 80]], { bend: true }]] as const)("the name of a %s section stays on the sheet above dimensions that reach the frame", async (_, places, more) => {
    const view = await cut(places, more), frame = frameOf(sheet().paper, sheet().landscape, sheet().size);
    // Its own name has just enough room below the edge of the sheet.
    await run("drawing.view.move", { view, place: { x: 200, y: frame.y + 26 } });
    const usual = name(await scene(), view), d = await diameter(view, wall("f31", "p41"));
    expect(usual.y).toBeGreaterThan(frame.y);
    for (const to of [{ x: 12, y: -12 }, { x: 6, y: -16 }, { x: 2, y: -9 }, { x: -12, y: -30 }]) {
      await run("drawing.dimension.move", { dimension: d, place: { kind: "leader", to } });
      const now = await scene(), box = name(now, view);
      expect([to, box.y >= frame.y, box.y + box.height <= now.views.get(view)!.y]).toEqual([to, true, true]);
      expect([to, boxesOverlap(box, now.dimensions.get(d)!.box, 0), now.warnings.some((w) => w.kind === "doesNotFit")]).toEqual([to, false, now.dimensions.get(d)!.box.y < frame.y]);
    }
  });

  it("says so when the name of a section finds no room above its dimensions", async () => {
    const view = await straight(), frame = frameOf(sheet().paper, sheet().landscape, sheet().size);
    await run("drawing.view.move", { view, place: { x: 200, y: frame.y + 26 } });
    // One beside the other over the whole width of the section.
    for (let i = 0; i < 9; i++) await diameter(view, wall("f31", "p41"), { place: { kind: "leader", to: { x: 3 + 14 * i - 28, y: -9 } }, before: "xxxx" });
    const now = await scene();
    expect(name(now, view).y).toBeGreaterThanOrEqual(frame.y);
    expect(now.warnings).toContainEqual({ kind: "doesNotFit" });
  });
});
