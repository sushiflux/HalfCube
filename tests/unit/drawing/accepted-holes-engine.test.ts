// What a diameter says about its hole beyond the number: a change of it is seen like one of the number, accepted, and kept apart from saying more or less. With the
// real engine and through the commands.
import { afterEach, expect, it } from "vitest";
import type { DrawingDimension, Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { drawingOnEngine, type OnEngine } from "./blocks-engine.ts";
import { bolt, deg, hole, m8, mm, part, points } from "./threaded-parts.ts";

const body = { body: "b900" };
const WALL = "f30:hole:p30:wall";
const place = { kind: "leader", to: { x: 15, y: 15 } } as const;

describeUnless(skipUnlessNativeRelease, "the hole of an accepted diameter", () => {
  let on: OnEngine;
  afterEach(() => on?.close());

  /** A block with one hole, a drawing of it with one more diameter at a face of the hole (or its "rim"), and what the tests do with that. `beside`: a bolt stands next to it. */
  async function start(own: object, at = WALL, full = true, beside = false) {
    on = await drawingOnEngine(part([100, 60, 40], [points(3, [[20, 30]]), hole("f30", 3, own), ...(beside ? bolt(70, "b20", [140, 20], 4, 20) : [])], beside ? [["b20", "f71"]] : []));
    await on.run("drawing.create", {});
    const sheet = () => on.drawing().sheets[0]!, view = sheet().views.find((v) => v.kind === "top")!.id, id = on.drawing().id;
    const { facts } = await on.drawings.measureTarget({ kind: "body", body: "b900" });
    const a = at === "rim" ? { kind: "edge", at: body, edge: facts!.openings[0]!.edges[0]!.edge } : { kind: "face", at: body, face: at };
    await on.run("drawing.dimension.add", { id, kind: "diameter", view, a, place });
    const dimension = sheet().dimensions.at(-1)!.id, stored = (): DrawingDimension => sheet().dimensions.find((d) => d.id === dimension)!;
    const set = (more: object) => on.run("drawing.dimension.set", { id, dimension, ...more });
    if (full) await set({ full: true });
    const commit = async (change: (doc: HalfCubeDocument) => HalfCubeDocument) => {
      on.model.document.commit(change(on.model.document.getSnapshot()));
      await on.settled();
    };
    return {
      stored,
      set,
      confirm: () => on.run<{ confirmed?: number }>("drawing.dimension.confirm", { id, dimension }),
      /** The hole step with other values; what is undefined is left out. */
      change: (more: object) => commit((doc) => ({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f30" ? (JSON.parse(JSON.stringify({ ...f, ...more })) as Feature) : f)) })),
      edit: (change: (d: DrawingDimension) => DrawingDimension) =>
        commit((doc) => ({ ...doc, drawings: doc.drawings!.map((d) => ({ ...d, sheets: d.sheets.map((s) => ({ ...s, dimensions: s.dimensions.map((x) => (x.id === dimension ? change(x) : x)) })) })) })),
      read: async () => {
        const { state, text, was } = (await on.drawings.sheetAhead(on.drawing(), sheet())).pages[0]!.dimensions.get(dimension)!;
        return [state, text, ...(was === undefined ? [] : [was])];
      },
    };
  }

  it("is changed when thread, pitch or tap hole say something else, and says what stood there", async () => {
    const x = await start({ ...m8(16), depth: mm(20), tipAngle: deg(118) });
    expect(x.stored().wasHole).toEqual({ whole: true, depth: 20, diameter: 6.75, thread: { size: "M8", pitch: 1.25, length: 16, fromFace: true } });
    expect(await x.read()).toEqual(["ok", "M8 – 16 deep, tap hole 20 deep"]);
    await x.change({ ...m8(8), depth: mm(12) });
    expect(await x.read()).toEqual(["changed", "M8 – 8 deep, tap hole 12 deep", "M8 – 16 deep, tap hole 20 deep"]);
    await x.confirm();
    expect(await x.read()).toEqual(["ok", "M8 – 8 deep, tap hole 12 deep"]);
    await x.change(m8(8, 1));
    expect(await x.read()).toEqual(["changed", "M8 × 1 – 8 deep, tap hole 12 deep", "M8 – 8 deep, tap hole 12 deep"]);
    await x.confirm();
    // The thread is gone altogether, the drill stays.
    await x.change({ thread: undefined });
    expect((await x.read()).slice(0, 2)).toEqual(["changed", "⌀6.75 × 12 deep"]);
  }, 60_000);

  it("is changed when a counterbore or countersink says something else, and not by another step", async () => {
    const x = await start({ holeType: "counterbore", counterboreDiameter: mm(15), counterboreDepth: mm(9), diameter: mm(9), throughAll: true }, "f30:hole:p30:cbore");
    const text = (await x.read())[1];
    expect(text).toBe("⌀9 through, counterbore ⌀15 × 9 deep");
    await x.change({ name: "Bohrung" });
    expect((await x.read())[0]).toBe("ok");
    await x.change({ counterboreDepth: mm(5) });
    expect(await x.read()).toEqual(["changed", "⌀9 through, counterbore ⌀15 × 5 deep", text]);
    await x.change({ counterboreDepth: mm(9), diameter: mm(7) });
    expect(await x.read()).toEqual(["changed", "⌀7 through, counterbore ⌀15 × 9 deep", text]);
    await x.change({ diameter: mm(9) });
    expect((await x.read())[0]).toBe("ok");
  }, 60_000);

  it("is changed when the depth behind a plain diameter is another one, or there is none any more", async () => {
    const x = await start({ depth: mm(20) }, "rim", false);
    expect(x.stored().wasHole).toEqual({ depth: 20 });
    expect(await x.read()).toEqual(["ok", "⌀8.5 × 20 deep"]);
    await x.change({ depth: mm(15) });
    expect(await x.read()).toEqual(["changed", "⌀8.5 × 15 deep", "⌀8.5 × 20 deep"]);
    expect((await x.confirm()).confirmed ?? 1).toBe(1);
    expect(x.stored().wasHole).toEqual({ depth: 15 });
    await x.change({ depth: undefined, throughAll: true });
    expect((await x.read())[0]).toBe("changed");
  }, 60_000);

  it("says nothing of a drawing that never stored it, and starts comparing when it is accepted", async () => {
    const x = await start({ depth: mm(20) }, "rim", false);
    await x.edit(({ wasHole: _wasHole, ...d }) => d);
    await x.change({ depth: mm(15) });
    expect(await x.read()).toEqual(["ok", "⌀8.5 × 15 deep"]);
    await x.confirm();
    expect(x.stored().wasHole).toEqual({ depth: 15 });
  }, 60_000);

  it("is not changed by saying more or less, and a change that nobody accepted does not get lost by that", async () => {
    const x = await start({ ...m8(16), depth: mm(20) }, "rim");
    await x.set({ full: false });
    expect(x.stored().wasHole).toEqual({ depth: 20 });
    expect(await x.read()).toEqual(["ok", "⌀6.75 × 20 deep"]);
    await x.set({ full: true });
    expect(x.stored().wasHole).toMatchObject({ whole: true, thread: { length: 16 } });
    await x.change(m8(12));
    await x.set({ full: false });
    expect((await x.read())[0]).toBe("changed");
    await x.confirm();
    expect(x.stored().wasHole).toEqual({ depth: 20 });
    expect((await x.read())[0]).toBe("ok");
  }, 60_000);

  it("is stored with the automatic dimensions, and stays the accepted one when they are made again for another scale", async () => {
    on = await drawingOnEngine(part([100, 60, 40], [points(3, [[20, 30]]), hole("f30", 3, { ...m8(16), depth: mm(20) })]));
    await on.run("drawing.create", {});
    const d = () => on.drawing().sheets[0]!.dimensions.find((x) => x.kind === "diameter")!;
    expect(d()).toMatchObject({ full: true, wasHole: { whole: true, depth: 20, thread: { size: "M8", length: 16 } } });
    const { id } = d(), doc = on.model.document.getSnapshot();
    on.model.document.commit({ ...doc, timeline: doc.timeline.map((f) => (f.id === "f30" ? { ...f, ...m8(12) } : f)) });
    await on.settled();
    await on.run("drawing.setScale", { id: on.drawing().id, scale: { paper: 1, model: 2 } });
    expect(d()).toMatchObject({ id, wasHole: { thread: { length: 16 } } });
    const state = async () => (await on.drawings.sheetAhead(on.drawing(), on.drawing().sheets[0]!)).pages[0]!.dimensions.get(id)!.state;
    expect(await state()).toBe("changed");
    await on.run("drawing.dimension.confirm", { id: on.drawing().id });
    expect(d()).toMatchObject({ id, wasHole: { thread: { length: 12 } } });
    expect(await state()).toBe("ok");
  }, 60_000);

  it("is compared on a sheet that shows several bodies as well", async () => {
    const x = await start({ ...m8(16), depth: mm(20) }, WALL, true, true);
    const [state, text] = await x.read();
    expect([state, x.stored().wasHole?.thread?.length]).toEqual(["ok", 16]);
    await x.change({ ...m8(12), depth: mm(15) });
    expect(await x.read()).toEqual(["changed", expect.stringContaining("M8 – 12"), text]);
    await x.confirm();
    expect((await x.read())[0]).toBe("ok");
  }, 60_000);

  it("is that of the other hole when the dimension is put on one", async () => {
    on = await drawingOnEngine(part([100, 60, 40], [points(3, [[20, 30]]), hole("f30", 3, { ...m8(16), depth: mm(20) }), points(4, [[70, 30]]), hole("f40", 4, { ...m8(10), depth: mm(14) })]));
    await on.run("drawing.create", {});
    const { id } = on.drawing(), sheet = () => on.drawing().sheets[0]!, view = sheet().views.find((v) => v.kind === "top")!.id;
    await on.run("drawing.dimension.add", { id, kind: "diameter", view, a: { kind: "face", at: body, face: WALL }, place });
    const d = () => sheet().dimensions.at(-1)!;
    await on.run("drawing.dimension.set", { id, dimension: d().id, full: true });
    expect(d().wasHole).toMatchObject({ depth: 20, thread: { length: 16 } });
    await on.run("drawing.dimension.reattach", { id, dimension: d().id, a: { kind: "face", at: body, face: "f40:hole:p40:wall" } });
    expect(d().wasHole).toMatchObject({ depth: 14, thread: { length: 10 } });
    expect((await on.drawings.sheetAhead(on.drawing(), sheet())).pages[0]!.dimensions.get(d().id)!.state).toBe("ok");
  }, 60_000);
});
