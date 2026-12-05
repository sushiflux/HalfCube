// The count of copied values (model/pattern-values.ts) against the real native engine: a pattern of the most places the application counts is
// solved, and the same pattern one place larger is refused by the engine with the same numbers (what a place copies, the most places that fit).
// Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { checkedSources, rectangularInstances, copySources } from "../../../app/src/model/sketch-relations.ts";
import { shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import type { ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { patternRoom } from "../../../app/src/model/pattern-values.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

/** The pattern shape without its check of the room (a rectangular row only): what the application would send if its count were wrong. */
const uncheckedPattern: ShapeModule<"pattern"> = {
  ...shapeModule("pattern")!,
  build(draft, input) {
    if (input.kind !== "rectangular") throw new Error("a row only");
    const sources = checkedSources(draft.sketch, input.sources, "A pattern");
    const layout = { count1: input.count1, count2: 1, direction1: 0, spacing1: input.spacing1!.value, direction2: 90, spacing2: input.spacing1!.value };
    const instances = rectangularInstances(layout).map(({ index, transform }) => ({ index, copies: copySources(draft, sources, transform, { mirror: false }) as string[] }));
    draft.pattern({ kind: "rectangular", sources, count1: input.count1, direction1: { value: 0, unit: "deg" }, spacing1: input.spacing1!, instances });
  },
};

describeUnless(skipUnlessNativeRelease, "the count of copied values against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** One sketch holding a point, a rectangle, a circle, an arc, an ellipse and a fit point spline, and the ids of each. */
  async function shapes() {
    const s = await openWith({ points: [], lines: [], circles: [], constraints: [] }, realLink(engine));
    const add = async (id: string, input: unknown): Promise<void> => {
      expect(await s.editor.addShape(id as "point", input as never)).toEqual({ ok: true });
    };
    await add("point", { at: { x: 5, y: 5 } });
    await add("rectangle", { corner1: { x: 20, y: 0 }, corner2: { x: 40, y: 10 } });
    await add("circle", { center: { x: 60, y: 0 }, diameter: mm(8) });
    await add("arc", { center: { x: 80, y: 0 }, start: { x: 90, y: 0 }, end: { x: 80, y: 10 } });
    await add("ellipse", { center: { x: 110, y: 0 }, majorEnd: { x: 125, y: 0 }, minor: { radius: mm(5) } });
    await add("spline", { kind: "fit", points: [{ x: 140, y: 0 }, { x: 145, y: 8 }, { x: 150, y: 0 }, { x: 155, y: 8 }] });
    const sk = s.now();
    return {
      s,
      point: [sk.points[0]!.id],
      rectangle: sk.lines.map((l) => l.id),
      circle: [sk.circles[0]!.id],
      arc: [sk.arcs![0]!.id],
      ellipse: [sk.ellipses![0]!.id],
      spline: [sk.splines![0]!.id],
    };
  }

  const cases = ["point", "rectangle", "circle", "arc", "ellipse", "spline", "mixed"] as const;
  it.each(cases)("%s: the most places the application counts are solved, one more is refused by the engine with the same numbers", async (name) => {
    const all = await shapes();
    const sources = name === "mixed" ? [...all.circle, ...all.arc, ...all.point] : all[name];
    const room = patternRoom(all.s.now(), sources);
    // The application refuses the place after the last one that fits, with the numbers of the engine.
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces + 1, spacing1: mm(5) })).toMatchObject({
      ok: false,
      reason: "invalid",
      code: "patternValues",
      params: { places: room.maxPlaces, perPlace: room.perPlace, max: 800 },
    });
    // The same pattern with one place more, made without the application's check: the engine refuses it, naming the same numbers.
    const bypass = await SketchEditorImpl.open({ link: realLink(engine), store: all.s.store, shapes: (id) => (id === "pattern" ? uncheckedPattern : shapeModule(id)) }, "f1", () => undefined);
    const refused = await bypass.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces + 1, spacing1: mm(5) });
    expect(refused).toMatchObject({ ok: false, reason: "engine", error: expect.any(EngineCommandError) });
    expect((refused as unknown as { error: EngineCommandError }).error.limit).toMatchObject({ what: "patternValues", perPlace: room.perPlace, maxPlaces: room.maxPlaces });
    await bypass.finish();
    // The last place that fits is taken by the engine.
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces, spacing1: mm(5) })).toEqual({ ok: true });
  }, 60_000);

  it("two patterns of one sketch share the room: the second has what the first leaves", async () => {
    const all = await shapes();
    const first = patternRoom(all.s.now(), all.point);
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.point, count1: 301, spacing1: mm(5) })).toEqual({ ok: true });
    const second = patternRoom(all.s.now(), all.circle);
    expect(first.maxPlaces).toBe(401);
    // 600 values are used: the circle copies 3 a place, 1 + 200 / 3 = 67 places fit.
    expect(second).toEqual({ perPlace: 3, maxPlaces: 67 });
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.circle, count1: 67, spacing1: mm(5) })).toEqual({ ok: true });
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.rectangle, count1: 2, spacing1: mm(5) })).toMatchObject({ ok: false, code: "patternNoRoom" });
  });

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
