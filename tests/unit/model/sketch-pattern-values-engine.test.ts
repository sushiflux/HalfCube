// The count of copied values (model/pattern-values.ts) against the real native engine. With maxPatternCopiedValues at 25000 the most places of
// a pattern (maxPatternInstances, 500) bind first for every source: a pattern of 500 places is solved (its copies are placed after the
// solve, so it takes about as long as the source alone), and one place more is refused by the application and by the engine alike.
// Skipped, with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { EngineCommandError } from "../../../app/src/engine/errors.ts";
import { SketchEditorImpl } from "../../../app/src/model/sketch-editor.ts";
import { checkedSources, rectangularInstances, copySources } from "../../../app/src/model/sketch-relations.ts";
import { shapeModule } from "../../../app/src/model/sketch-shape-registry.ts";
import type { ShapeModule } from "../../../app/src/model/sketch-shape.ts";
import { MAX_PATTERN_INSTANCES } from "../../../app/src/engine/generated/protocol.ts";
import { copiedValues, MAX_PATTERN_COPIED_VALUES, patternRoom } from "../../../app/src/model/pattern-values.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mm, openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

/** The pattern shape without its check of the room (a rectangular row only): what the application would send if its count were wrong. */
const uncheckedPattern: ShapeModule<"pattern"> = {
  ...shapeModule("pattern")!,
  build(draft, input) {
    if (input.kind !== "rectangular" || typeof input.count1 !== "number") throw new Error("a row with a fixed count only");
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
  it.each(cases)("%s: the most places of a pattern are solved, one more is refused by the application and by the engine", async (name) => {
    const all = await shapes();
    const sources = name === "mixed" ? [...all.circle, ...all.arc, ...all.point] : all[name];
    const room = patternRoom(all.s.now(), sources);
    expect(room.maxPlaces).toBe(MAX_PATTERN_INSTANCES);
    expect(room.perPlace * (MAX_PATTERN_INSTANCES - 1)).toBeLessThan(MAX_PATTERN_COPIED_VALUES);
    // The application refuses the place after the last one.
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces + 1, spacing1: mm(5) })).toMatchObject({ ok: false, reason: "invalid" });
    // The same pattern made without the application's check: the engine refuses it as too many places.
    const bypass = await SketchEditorImpl.open({ link: realLink(engine), store: all.s.store, shapes: (id) => (id === "pattern" ? uncheckedPattern : shapeModule(id)) }, "f1", () => undefined);
    const refused = await bypass.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces + 1, spacing1: mm(5) });
    expect(refused).toMatchObject({ ok: false, reason: "engine", error: expect.any(EngineCommandError) });
    expect((refused as unknown as { error: EngineCommandError }).error.limit).toMatchObject({ what: "patternInstances", actual: room.maxPlaces + 1 });
    await bypass.finish();
    // The last place is taken by the engine, every copy placed.
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources, count1: room.maxPlaces, spacing1: mm(5) })).toEqual({ ok: true });
    const pattern = all.s.now().patterns![0]!;
    expect(pattern.instances).toHaveLength(MAX_PATTERN_INSTANCES - 1);
    expect(copiedValues(all.s.now())).toBe(room.perPlace * (MAX_PATTERN_INSTANCES - 1));
  }, 120_000);

  it("two patterns of one sketch share the room: the second has what the first leaves, here still the most places", async () => {
    const all = await shapes();
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.point, count1: 301, spacing1: mm(5) })).toEqual({ ok: true });
    const second = patternRoom(all.s.now(), all.circle);
    expect(second).toEqual({ perPlace: 3, maxPlaces: Math.min(MAX_PATTERN_INSTANCES, 1 + Math.floor((MAX_PATTERN_COPIED_VALUES - 600) / 3)) });
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.circle, count1: 67, spacing1: mm(5) })).toEqual({ ok: true });
    expect(await all.s.editor.addShape("pattern", { kind: "rectangular", sources: all.rectangle, count1: 2, spacing1: mm(5) })).toEqual({ ok: true });
  }, 60_000);

  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
