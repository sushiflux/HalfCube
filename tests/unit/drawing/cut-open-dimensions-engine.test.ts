// Whatever points at a hole or an edge that a section or a broken-out place no longer shows, with the shapes and lines of the real engine: distances, angles, coordinates,
// thicknesses, chamfers, tables of holes, notes and signs. Also where the arrow of a hole cut beside its middle ends, and texts placed over the frame.
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { frameFor, readOnSheet } from "../../../app/src/drawing/scene.ts";
import { frameOf } from "../../../app/src/drawing/frames.ts";
import type { SheetScene } from "../../../app/src/drawing/types.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingOnEngine, type OnEngine } from "./blocks-engine.ts";
import { hole, mm, part, points } from "./threaded-parts.ts";

const at = { body: "b900" };
const face = (name: string, more: object = {}) => ({ kind: "face", at, face: name, ...more });
const edge = (name: string) => ({ kind: "edge", at, edge: name });
const wall = (point: string, more: object = {}) => face(`f31:hole:${point}:wall`, more);
const rim = (point: string) => edge(`f31:hole:${point}:rim`);
const LEFT = { kind: "extent", axis: "x", end: "low" };
const below = (row: number) => ({ kind: "row", side: "below", row });
const UP = { kind: "leader", to: { x: 12, y: -12 } };
const common = { component: "root", name: "Schritt" };

/** A pocket from the front, 30 mm deep, with one slanted wall. */
const pocket = [
  { ...common, id: "f40", type: "sketch", visible: false, plane: { kind: "originPlane", plane: "xz" }, sketch: {
    points: [[98, 8], [114, 8], [114, 18], [106, 18]].map(([x, y], i) => ({ id: `p7${i}`, x, y })),
    lines: [0, 1, 2, 3].map((i) => ({ id: `l7${i}`, p1: `p7${i}`, p2: `p7${(i + 1) % 4}`, construction: false })), circles: [], constraints: [] } },
  { ...common, id: "f41", type: "extrude", profile: { sketch: "f40", region: "l70,l71,l72,l73" }, extent: "oneSide", distance: mm(-30), operation: "cut", body: "b900" },
];

describeUnless(skipUnlessNativeRelease, "dimensions in views that are cut open", () => {
  let on: OnEngine, id: string, top: string, front: string, fresh: ReturnType<OnEngine["model"]["document"]["getSnapshot"]>;
  const sheet = () => on.drawing().sheets[0]!;
  const input = async () => (await on.drawings.sheetAhead(on.drawing(), sheet())).input;
  const scene = async (): Promise<SheetScene> => (await on.drawings.sheetAhead(on.drawing(), sheet())).pages[0]!;
  const run = <T>(command: string, params: object): Promise<T> => on.run<T>(command, { id, ...params });
  const cut = async (place: number): Promise<string> => (await run<{ view: string }>("drawing.view.section", { view: top, points: [{ u: -5, v: place }, { u: 125, v: place }] })).view;
  const moveTo = (view: string, place: number) => run("drawing.view.editSection", { view, move: { leg: 0, at: place } });
  const dimension = async (view: string, params: object): Promise<string> => (await run<{ dimension: { id: string } }>("drawing.dimension.add", { view, ...params })).dimension.id;
  const refused = (command: string, params: object) => on.model.commands.run(command, { id, ...params });
  const open = (outline: readonly (readonly [number, number])[]) => run("drawing.view.addBrokenOut", { view: front, outline: outline.map(([u, v]) => ({ u, v })), depth: -45 });
  /** What the dimensions are on the sheet, those whose marks go to the output, and those the sheet says are lost. */
  const read = async (ids: readonly string[]) => {
    const { dimensions, warnings, marks } = await scene();
    const printed = new Set(marks.flatMap((m) => (m.kind === "text" && m.owner.kind === "dimension" && !m.screenOnly ? [m.owner.id] : [])));
    const lost = new Set(warnings.flatMap((w) => (w.kind === "dimensionLost" ? [w.dimension] : [])));
    return ids.map((d) => `${dimensions.get(d)!.state}${printed.has(d) ? " printed" : ""}${lost.has(d) ? " said" : ""}`);
  };
  const SHOWN = "ok printed", GONE = "lost said";
  const REFUSED = { ok: false, error: { details: { drawing: "symbolNoLine" } } };

  beforeAll(async () => {
    // Two equal holes behind each other as the front view looks (p41, p43), one behind an equal one on the other side (p40, p42), and one that is 8 mm deep.
    on = await drawingOnEngine(part([120, 90, 25], [points(4, [[85, 45], [35, 45], [85, 75], [35, 70]]), hole("f31", 4, { diameter: mm(7), throughAll: true }, 4), points(5, [[15, 20]]), hole("f32", 5, { diameter: mm(8), depth: mm(8) }), ...pocket]));
    await on.run("drawing.create", {});
    id = on.drawing().id;
    top = sheet().views.find((v) => v.kind === "top")!.id;
    front = sheet().views.find((v) => v.kind === "front")!.id;
    fresh = on.model.document.getSnapshot();
  }, 60_000);
  beforeEach(async () => {
    on.model.document.load(fresh);
    await on.settled();
  });
  afterAll(() => on?.close());

  it("distances to a hole go with it when the section moves away, and come back", async () => {
    const view = await cut(45);
    const ids = [
      await dimension(view, { kind: "distance", axis: "horizontal", a: LEFT, b: wall("p41"), place: below(1) }),
      await dimension(view, { kind: "distance", axis: "horizontal", a: rim("p41"), b: rim("p40"), place: below(2) }),
      await dimension(view, { kind: "distance", axis: "horizontal", a: wall("p41", { side: "low" }), b: wall("p41", { side: "high" }), place: below(3) }),
      ...(await run<{ dimensions: { id: string }[] }>("drawing.dimension.addChain", { view, refs: [LEFT, rim("p41"), rim("p40")], axis: "horizontal", place: below(4) })).dimensions.map((d) => d.id),
    ];
    const before = await scene(), all = (state: string) => ids.map(() => state);
    expect(ids).toHaveLength(5);
    expect(await read(ids)).toEqual(all(SHOWN));
    for (const place of [55, 70]) {
      await moveTo(view, place);
      expect([place, await read(ids)]).toEqual([place, all(GONE)]);
    }
    await moveTo(view, 45);
    expect((await scene()).marks).toEqual(before.marks);
  });

  it("distances on edges and faces that the section cuts elsewhere, and on corners, stay", async () => {
    const view = await cut(45);
    const ids = [
      await dimension(view, { kind: "distance", axis: "vertical", a: edge("f2:start:l20"), b: edge("f2:end:l20"), place: { kind: "row", side: "right", row: 1 } }),
      await dimension(view, { kind: "distance", axis: "horizontal", a: face("f2:side:l23"), b: face("f2:side:l21"), place: below(1) }),
      await dimension(view, { kind: "distance", axis: "horizontal", a: { kind: "vertex", at, vertex: "f2:end:p20" }, b: { kind: "vertex", at, vertex: "f2:end:p21" }, place: below(2) }),
    ];
    for (const place of [45, 55, 20]) {
      await moveTo(view, place);
      expect([place, await read(ids)]).toEqual([place, [SHOWN, SHOWN, SHOWN]]);
    }
  });

  it("the outline of a hole is measured only where it is cut through its middle", async () => {
    const view = await cut(45), sides = { kind: "distance", axis: "horizontal", a: wall("p41", { side: "low" }), b: wall("p41", { side: "high" }), place: below(1) };
    const d = await dimension(view, sides);
    await moveTo(view, 46.5);
    expect(await read([d])).toEqual([GONE]);
    expect(await refused("drawing.dimension.add", { view, ...sides })).toMatchObject(REFUSED);
  });

  it("an angle goes with its wall", async () => {
    const view = await cut(20), angle = { kind: "angle", a: face("f41:side:l73"), b: face("f41:side:l70"), place: { kind: "arc", radius: 12, sector: 0 } };
    const d = await dimension(view, angle);
    expect(await read([d])).toEqual([SHOWN]);
    await moveTo(view, 45);
    expect(await read([d])).toEqual([GONE]);
    expect(await refused("drawing.dimension.add", { view, ...angle })).toMatchObject(REFUSED);
  });

  it("coordinates, the rows of a table of holes and a thickness go with what a level section cuts off", async () => {
    const level = (await run<{ view: string }>("drawing.view.section", { view: front, points: [{ u: -5, v: 20 }, { u: 125, v: 20 }] })).view;
    const origin = [{ kind: "vertex", at, vertex: "f2:start:p20" }], refs = [wall("p41"), face("f32:hole:p50:wall")];
    const { dimensions, table } = await run<{ dimensions: { id: string }[]; table: { id: string } }>("drawing.dimension.addOrdinate", { view: level, origin, refs, table: true });
    const deep = dimensions.map((d) => d.id).filter((d) => JSON.stringify(sheet().dimensions.find((x) => x.id === d)).includes("f32")), others = dimensions.map((d) => d.id).filter((d) => !deep.includes(d));
    const rows = async () => (await scene()).holeTables!.get(table.id)!.rows.map((r) => r.state);
    expect(deep).toHaveLength(2);
    expect([await read(deep), await rows()]).toEqual([[SHOWN, SHOWN], ["ok", "ok"]]);
    // The section looks up: with the line under the part all of it is there, and its thickness is that between the two faces.
    await moveTo(level, -5);
    const { dimension: thick } = await run<{ dimension: { id: string } }>("drawing.dimension.thickness", { view: level, at, face: "f2:start", spot: { u: 60, v: -45 } });
    expect(await read([thick.id])).toEqual([SHOWN]);
    await moveTo(level, 12);
    expect([await read([...deep, thick.id]), new Set(await read(others)), await rows()]).toEqual([[GONE, GONE, GONE], new Set([SHOWN]), ["ok", "lost"]]);
    expect(await refused("drawing.dimension.addOrdinate", { view: level, origin, refs })).toMatchObject(REFUSED);
    await moveTo(level, 20);
    expect([await read(deep), await rows()]).toEqual([[SHOWN, SHOWN], ["ok", "ok"]]);
  });

  it("notes and signs go with their line, in a section and in its detail", async () => {
    const view = await cut(45), detail = (await run<{ view: string }>("drawing.view.detail", { view, centre: { u: 35, v: 12 }, radius: 12 })).view;
    const spot = { kind: "cut", at, face: "f31:hole:p41:wall" };
    for (const on of [view, detail]) {
      await run("drawing.callout.add", { view: on, spot, share: 0.5, text: "gerieben", to: { x: 14, y: -14 } });
      await run("drawing.symbol.add", { view: on, spot, share: 0.5, to: { x: -14, y: -14 }, kind: "datum", letter: "A" });
    }
    const lost = async () => (await scene()).warnings.map((w) => w.kind).filter((k) => k === "calloutLost" || k === "symbolLost").sort();
    expect(await lost()).toEqual([]);
    await moveTo(view, 55);
    expect(await lost()).toEqual(["calloutLost", "calloutLost", "symbolLost", "symbolLost"]);
  });

  it("a broken-out place takes the dimensions of what it does not show, and only those", async () => {
    const both = async (point: string) => [
      await dimension(front, { kind: "diameter", a: wall(point), place: UP }),
      await dimension(front, { kind: "distance", axis: "horizontal", a: LEFT, b: rim(point), place: below(3) }),
    ];
    const shown = await both("p41"), behind = await both("p43"), beside = await both("p42");
    expect(await read([...shown, ...behind, ...beside])).toEqual(Array(6).fill(SHOWN));
    await open([[25, -3], [48, -3], [48, 28], [25, 28]]);
    expect(await read([...shown, ...behind, ...beside])).toEqual([SHOWN, SHOWN, GONE, GONE, SHOWN, SHOWN]);
    expect(await refused("drawing.dimension.add", { view: front, kind: "diameter", a: wall("p43"), place: UP })).toMatchObject(REFUSED);
    const detail = (await run<{ view: string }>("drawing.view.detail", { view: front, centre: { u: 35, v: 12 }, radius: 10 })).view;
    expect(await read([await dimension(detail, { kind: "diameter", a: wall("p41"), place: UP })])).toEqual([SHOWN]);
    expect(await refused("drawing.dimension.add", { view: detail, kind: "diameter", a: wall("p43"), place: UP })).toMatchObject(REFUSED);
    await run("drawing.view.removeBrokenOut", { view: front, index: 0 });
    expect(await read([...shown, ...behind, ...beside])).toEqual(Array(6).fill(SHOWN));
  });

  it("a dimension is attached again in the part of a bent section that shows the new place", async () => {
    const view = (await run<{ view: string }>("drawing.view.section", { view: top, points: [{ u: -5, v: 45 }, { u: 60, v: 45 }, { u: 85, v: 75 }], bend: true })).view;
    const stored = (d: string) => sheet().dimensions.find((x) => x.id === d)!;
    const round = await dimension(view, { kind: "diameter", a: wall("p41"), place: UP }), sides = await dimension(view, { kind: "distance", axis: "horizontal", a: wall("p41", { side: "low" }), b: wall("p41", { side: "high" }), place: below(1) });
    expect(await refused("drawing.dimension.reattach", { dimension: round, a: wall("p42"), arm: "first" })).toMatchObject({ ok: false });
    await run("drawing.dimension.reattach", { dimension: round, a: wall("p42") });
    await run("drawing.dimension.reattach", { dimension: sides, a: wall("p42", { side: "low" }), b: wall("p42", { side: "high" }), arm: "second" });
    expect([stored(round).arm, stored(sides).arm, await read([round, sides])]).toEqual(["second", "second", [SHOWN, SHOWN]]);
    await run("drawing.dimension.reattach", { dimension: round, a: wall("p41") });
    expect(stored(round)).not.toHaveProperty("arm");
    expect(await read([round])).toEqual([SHOWN]);
    expect(await refused("drawing.dimension.reattach", { dimension: await dimension(top, { kind: "diameter", a: rim("p41"), place: UP }), a: rim("p42"), arm: "second" })).toMatchObject({ ok: false, error: { code: "invalid_params" } });
  });

  it("the arrow of a hole cut beside its middle ends on the drawn edge", async () => {
    const view = await cut(45), ids = await Promise.all([12, -12].map((x) => dimension(view, { kind: "diameter", a: wall("p41"), place: { kind: "leader", to: { x, y: -12 } } })));
    /** How far from the middle of the hole each arrow ends, in mm of the part. */
    const ends = async () => {
      const now = await input(), found = frameOf(now, await scene(), view)!, { marks } = await scene();
      return ids.map((d) => {
        const own = sheet().dimensions.find((x) => x.id === d)!, frame = frameFor(found, own, now.answers), { geometry } = readOnSheet(now, own, frame), g = geometry as Extract<typeof geometry, { kind: "round" }>;
        const tip = marks.flatMap((m) => (m.kind === "fill" && m.owner.kind === "dimension" && m.owner.id === d ? [m.points[0]!] : []))[0]!;
        return Math.abs(tip.x - frame.papers.model.at(g.u, g.v).x) / frame.papers.model.factor;
      });
    };
    for (const [place, half] of [[45, 3.5], [46.5, Math.sqrt(3.5 ** 2 - 1.5 ** 2)], [48, Math.sqrt(3.5 ** 2 - 3 ** 2)], [43.5, Math.sqrt(3.5 ** 2 - 1.5 ** 2)]] as const) {
      await moveTo(view, place);
      expect(await read(ids)).toEqual([SHOWN, SHOWN]);
      for (const end of await ends()) expect(end).toBeCloseTo(half, 3);
    }
  });

  it("says so when a text placed by hand reaches over the frame, and moves nothing", async () => {
    const d = await dimension(top, { kind: "diameter", a: rim("p42"), place: UP }), says = async () => (await scene()).warnings.filter((w) => w.kind === "doesNotFit").length;
    expect(await says()).toBe(0);
    await run("drawing.dimension.move", { dimension: d, place: { kind: "leader", to: { x: 400, y: -12 } } });
    expect(await says()).toBe(1);
    expect((await scene()).dimensions.get(d)!.box.x).toBeGreaterThan(400);
  });
});
