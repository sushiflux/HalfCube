// Where the line of a thickness ends in a section with a bend, with the shapes and lines of the real engine: on the face it means, in the part it belongs to, and never on
// a cut face, which would be the inside of another body.
import { dimensionCounts } from "../../../app/src/screens/main/drawing/drawing-words.ts";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeUnless, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { blocks, bodyOf, drawingOnEngine, type OnEngine } from "./blocks-engine.ts";

describeUnless(skipUnlessNativeRelease, "a thickness in a section with a bend", () => {
  let on: OnEngine, id: string, view: string;
  const LOW = 2, SHORT = 18, TALL = 25;

  beforeAll(async () => {
    // The line runs through the first block, turns off at x = 100 and runs through the second one. Behind each of the two stands a taller one, the first of them far beyond the bend.
    on = await drawingOnEngine(blocks([["Vorn", 80, 10, SHORT, 0, -5], ["Hinten", 10, 60, SHORT, 95, 40], ["Lang", 300, 10, TALL, 0, 110], ["Hoch", 10, 60, TALL, 60, 40]]));
    await on.run("drawing.create", {});
    id = on.drawing().id;
    const top = on.drawing().sheets[0]!.views.find((v) => v.kind === "top")!.id;
    ({ view } = await on.run<{ view: string }>("drawing.view.section", { id, view: top, points: [{ u: -20, v: 0 }, { u: 100, v: 0 }, { u: 100, v: 105 }], bend: true }));
  }, 60_000);
  afterAll(() => on?.close());

  /** The k-th side of a block as the engine names it. */
  const sideOf = (body: number, k: number): string => on.model.getModelView().bodies.find((b) => b.id === bodyOf(body))!.faces.find((f) => f.name.endsWith(`:side:l${1000 + 10 * body + k}`))!.name;

  /** The thickness of a body where it stands out over the one that is cut before it, `along` the picture; where its line ends, in mm of the part from the left and from the bottom. */
  async function thickness(body: number, along: number) {
    for (const { name } of on.model.getModelView().bodies.find((b) => b.id === bodyOf(body))!.faces) {
      const made = await on.model.commands.run("drawing.dimension.thickness", { id, view, at: { body: bodyOf(body) }, face: name, spot: { u: along, v: TALL - LOW } });
      if (!made.ok) continue;
      const { dimension: d } = made.result as { dimension: { id: string; arm?: string; was: number } }, scene = (await on.drawings.sheetAhead(on.drawing(), on.drawing().sheets[0]!)).pages[0]!, box = scene.views.get(view)!;
      const factor = scene.scale.paper / scene.scale.model, start = scene.marks.flatMap((m) => (m.kind === "stroke" && m.owner.kind === "dimension" && m.owner.id === d.id ? m.curves : []))[0]!;
      if (start.kind !== "line") throw new Error("no line");
      const state = scene.dimensions.get(d.id)!.state;
      await on.run("drawing.dimension.delete", { id, dimension: d.id });
      if (state !== "ok") continue;
      return { arm: d.arm, was: d.was, x: (start.start.x - box.x) / factor, up: (box.y + box.height - start.start.y) / factor };
    }
    return null;
  }

  it("behind the bend it points past the cut face at the body behind it", async () => {
    const found = (await thickness(3, 160))!;
    expect([found.arm, found.was]).toEqual(["second", 10]);
    expect(found.up).toBeGreaterThan(SHORT);
    expect(found.up).toBeLessThan(TALL);
  });

  it("is refused for a body the section cut away and for a face that is cut everywhere, and nothing is made", async () => {
    const start = on.model.document.getSnapshot(), top = on.drawing().sheets[0]!.views.find((v) => v.kind === "top")!.id;
    const behind = (await on.run<{ view: string }>("drawing.view.section", { id, view: top, points: [{ u: -20, v: 60 }, { u: 200, v: 60 }] })).view, before = on.model.document.getSnapshot();
    const refusals = async (of: string, body: number, u: number) => {
      const said = new Set<string>();
      for (const { name } of on.model.getModelView().bodies.find((b) => b.id === bodyOf(body))!.faces) {
        const answer = await on.model.commands.run("drawing.dimension.thickness", { id, view: of, at: { body: bodyOf(body) }, face: name, spot: { u, v: 5 } });
        expect(answer.ok).toBe(false);
        if (!answer.ok) said.add((answer.error.details as { drawing: string }).drawing);
      }
      return [...said];
    };
    // The first block stands before the line of the straight section; the second one is what the part behind the bend cuts.
    expect(await refusals(behind, 0, 40)).toContain("symbolNoLine");
    expect(await refusals(view, 1, 160)).toContain("symbolNoLine");
    expect(on.model.document.getSnapshot()).toBe(before);
    on.model.document.load(start);
    await on.settled();
  });

  it("a dimension the line has moved away from counts as hidden, not as lost", async () => {
    const sheet = () => on.drawing().sheets[0]!, before = on.model.document.getSnapshot();
    const add = await on.run<{ dimension: { id: string } }>("drawing.dimension.add", { id, view, kind: "distance", axis: "horizontal", a: { kind: "face", at: { body: bodyOf(0) }, face: sideOf(0, 3) }, b: { kind: "face", at: { body: bodyOf(0) }, face: sideOf(0, 1) }, place: { kind: "row", side: "below", row: 2 } });
    const counts = async () => dimensionCounts((await on.drawings.sheetAhead(on.drawing(), sheet())).pages[0]!);
    expect(await counts()).toEqual({ changed: 0, lost: 0, hidden: 0 });
    // Now the line turns off within the block, and the far end of the dimension lies beyond the bend.
    await on.run("drawing.view.editSection", { id, view, turn: { at: 60, to: { u: 60, v: 105 } } });
    expect(await counts()).toEqual({ changed: 0, lost: 0, hidden: 1 });
    expect(sheet().dimensions.some((d) => d.id === add.dimension.id)).toBe(true);
    on.model.document.load(before);
    await on.settled();
  });

  it("before the bend it points at a place that part shows, however far the face goes on", async () => {
    const found = (await thickness(2, 40))!;
    expect([found.arm, found.was]).toEqual([undefined, 10]);
    // Over the cut block or between it and the bend.
    expect(found.up > SHORT || found.x > 80).toBe(true);
    expect(found.x).toBeGreaterThan(0);
    expect(found.x).toBeLessThan(100);
  });
});
