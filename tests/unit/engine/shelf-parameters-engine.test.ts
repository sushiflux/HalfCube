// A shelf whose number of columns is a formula, against the real engine: the width goes from 100 to 200 to 400 mm and back, and the volume of the body is
// compared with the one calculated by hand. The compartments are a pattern once of the cutting step and once inside the sketch. One column (a count
// of 1) is an ordinary case: the pattern copies nothing and the step stays. Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { documentProblems } from "../../../app/src/document/validate.ts";
import { documentScope } from "../../../app/src/document/expression-bindings.ts";
import { parseValueInput } from "../../../app/src/document/expression-input.ts";
import { SKETCH_ORIGIN } from "../../../app/src/document/types.ts";
import type { Quantity } from "../../../app/src/document/types.ts";
import { sketchFeature } from "../../../app/src/model/doc-edit.ts";
import type { SketchEditor } from "../../../app/src/model/editors.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { okResult } from "../commands/helpers.ts";
import { realLink } from "../model/real-engine-link.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

const SLOW = 60_000;
const FRAME = 10;
const INNER = 4;
const DEPTH = 30;
/** The columns the formula "if(Breite >= 400 mm; 4; if(Breite >= 200 mm; 2; 1))" gives. */
const nested = (width: number): number => (width >= 400 ? 4 : width >= 200 ? 2 : 1);
const simple = (width: number): number => (width >= 200 ? 2 : 1);
/** The volume of the shelf: the block without its compartments, which share what the frame and the inner walls leave. */
function volume(width: number, height: number, columns: number, rows: number): number {
  const share = (total: number, n: number): number => total - 2 * FRAME - (n - 1) * INNER;
  return (width * height - share(width, columns) * share(height, rows)) * DEPTH;
}

describeUnless(skipUnlessNativeRelease, "a shelf that follows its parameters, against the real engine", () => {
  let engine: TestEngine;
  let m: HalfCubeModelImpl;
  const ids = new Map<string, string>();
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
    m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Regal", documentId: "doc-shelf" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    ids.clear();
    await parameter("Breite", "100 mm");
    await parameter("Wuerfel", "100 mm");
    await parameter("Rahmen", `${FRAME} mm`);
    await parameter("Innen", `${INNER} mm`);
    await parameter("Spalten", "if(Breite >= 200 mm; 2; 1)", "number");
    await parameter("Fach", "(Breite - 2 * Rahmen - (Spalten - 1) * Innen) / Spalten");
  }, SLOW);
  afterEach(() => engine.client.stop());

  const run = async <R = unknown>(id: string, params: unknown) => okResult<R>(await m.commands.run(id, params));
  const doc = () => m.document.getSnapshot();
  async function parameter(name: string, value: string, kind?: string) {
    const made = await run<{ parameter: { id: string } }>("parameter.add", { name, value, ...(kind ? { kind } : {}) });
    ids.set(name, made.parameter.id);
  }
  const set = (name: string, value: string) => run("parameter.set", { id: ids.get(name)!, value });

  /** The bodies after a build in which every step is fine. */
  async function built() {
    const done = await m.sync.refresh();
    if (done.kind !== "done") throw new Error(done.kind);
    expect(done.value.message.steps.filter((s) => s.state === "error")).toEqual([]);
    expect(documentProblems(doc())).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
    return m.getModelView().bodies;
  }
  const only = async (): Promise<number> => {
    const bodies = await built();
    expect(bodies).toHaveLength(1);
    return bodies[0]!.volume;
  };

  const q = (text: string): Quantity => {
    const r = parseValueInput(text, { kind: "length", scope: documentScope(doc()) });
    if (!r.ok) throw new Error(`"${text}": ${r.error}`);
    return r.value;
  };
  const ok = (outcome: unknown) => expect(outcome).toEqual({ ok: true });

  /** A rectangle in the open sketch at x, y from the origin with a width and a height, each a formula; the ids of its lines. */
  async function rectangle(sketch: SketchEditor, x: string, y: string, width: string, height: string): Promise<string[]> {
    const before = new Set(sketch.getView().lines.map((l) => l.id));
    ok(await sketch.addRectangle({ x: 111, y: 112 }, { x: 161, y: 152 }));
    const view = sketch.getView();
    const lines = view.lines.filter((l) => !before.has(l.id));
    const at = (id: string) => view.points.find((p) => p.id === id)!;
    const flat = lines.find((l) => Math.abs(at(l.p1).y - 112) < 1e-6 && Math.abs(at(l.p2).y - 112) < 1e-6)!;
    const upright = lines.find((l) => Math.abs(at(l.p1).x - 111) < 1e-6 && Math.abs(at(l.p2).x - 111) < 1e-6)!;
    const corner = [flat.p1, flat.p2].find((p) => Math.abs(at(p).x - 111) < 1e-6)!;
    const label = { x: 0, y: 0 };
    ok(await sketch.addDimension("distanceX", [SKETCH_ORIGIN, corner], q(x), label));
    ok(await sketch.addDimension("distanceY", [SKETCH_ORIGIN, corner], q(y), label));
    ok(await sketch.addDimension("distance", [flat.id], q(width), label));
    ok(await sketch.addDimension("distance", [upright.id], q(height), label));
    return lines.map((l) => l.id);
  }
  async function sketchOf(x: string, y: string, width: string, height: string): Promise<string> {
    const sketch = await m.startSketch("xy");
    await rectangle(sketch, x, y, width, height);
    await sketch.finish();
    return doc().timeline.at(-1)!.id;
  }

  async function block() {
    const sketch = await sketchOf("1 mm", "1 mm", "Breite", "Wuerfel");
    return run<{ feature: string; body: string }>("extrude.create", { sketch, distance: `${DEPTH} mm`, operation: "newBody" });
  }

  it("a pattern of the cutting step: 100, 200, 400 mm and back, every width with the volume calculated by hand", async () => {
    const { body } = await block();
    const sketch = await sketchOf("1 mm + Rahmen", "1 mm + Rahmen", "Fach", "Wuerfel - 2 * Rahmen");
    const cut = await run<{ feature: string }>("extrude.create", { sketch, distance: `${DEPTH} mm`, operation: "cut", target: body });
    // The width is 100: the pattern is made with one place, which copies nothing.
    const pattern = await run<{ feature: string }>("pattern.create", {
      source: "steps", objects: [cut.feature], direction1: { kind: "originAxis", axis: "x" }, count1: "Spalten", spacing1: "Fach + Innen", operation: "cut", targets: [body],
    });
    expect(doc().timeline.find((f) => f.id === pattern.feature)).toMatchObject({ count1: { value: 1, expression: "Spalten" } });
    // A step after it on the shelf: it keeps its body whatever the count is.
    await run("move.create", { objects: [body], x: "5 mm" });
    for (const width of [100, 200, 400, 100, 200]) {
      await set("Breite", `${width} mm`);
      expect(await only(), `${width} mm`).toBeCloseTo(volume(width, 100, simple(width), 1), 4);
    }
    await set("Spalten", "if(Breite >= 4 * Wuerfel; 4; if(Breite >= 2 * Wuerfel; 2; 1))");
    for (const width of [400, 399, 100]) {
      await set("Breite", `${width} mm`);
      expect(await only(), `${width} mm`).toBeCloseTo(volume(width, 100, nested(width), 1), 4);
    }
  }, SLOW);

  it("compartments in two directions, the rows following the height", async () => {
    await parameter("Hoehe", "100 mm");
    await parameter("Reihen", "if(Hoehe > 100 mm and Breite >= 200 mm; 2; 1)", "number");
    await parameter("FachHoehe", "(Hoehe - 2 * Rahmen - (Reihen - 1) * Innen) / Reihen");
    const outer = await sketchOf("1 mm", "1 mm", "Breite", "Hoehe");
    const { body } = await run<{ body: string }>("extrude.create", { sketch: outer, distance: `${DEPTH} mm`, operation: "newBody" });
    const sketch = await sketchOf("1 mm + Rahmen", "1 mm + Rahmen", "Fach", "FachHoehe");
    const cut = await run<{ feature: string }>("extrude.create", { sketch, distance: `${DEPTH} mm`, operation: "cut", target: body });
    await run("pattern.create", {
      source: "steps", objects: [cut.feature], direction1: { kind: "originAxis", axis: "x" }, direction2: { kind: "originAxis", axis: "y" },
      count1: "Spalten", count2: "Reihen", spacing1: "Fach + Innen", spacing2: "FachHoehe + Innen", operation: "cut", targets: [body],
    });
    // One place; a row; both directions; a column only (the first count is 1 while the second is not).
    for (const [width, height, columns, rows] of [[100, 100, 1, 1], [200, 100, 2, 1], [200, 200, 2, 2]] as const) {
      await set("Breite", `${width} mm`);
      await set("Hoehe", `${height} mm`);
      expect(await only(), `${width} x ${height}`).toBeCloseTo(volume(width, height, columns, rows), 4);
    }
    await set("Spalten", "1");
    await set("Breite", "200 mm");
    expect(await only(), "one column, two rows").toBeCloseTo(volume(200, 200, 1, 2), 4);
  }, SLOW);

  it("new bodies: cubes side by side, none of them lost when the count passes through 1", async () => {
    const { body } = await run<{ body: string }>("box.create", { plane: "xy", width: "Wuerfel", depth: "Wuerfel", height: "Wuerfel" });
    const { feature } = await run<{ feature: string }>("pattern.create", { objects: [body], direction1: { kind: "originAxis", axis: "x" }, count1: "Spalten", spacing1: "Wuerfel + Innen" });
    for (const [width, count] of [[100, 1], [200, 2], [100, 1], [400, 2]] as const) {
      await set("Breite", `${width} mm`);
      const bodies = await built();
      expect(bodies.map((b) => Math.round(b.volume))).toEqual(Array.from({ length: count }, () => 1_000_000));
      expect(doc().components.flatMap((c) => c.bodies).filter((b) => b.createdBy === feature)).toHaveLength(count - 1);
    }
  }, SLOW);

  it("a pattern inside the sketch: the copies come and go with the width, and the frame stays the same area", async () => {
    const editor = await m.startSketch("xy");
    const sketch = doc().timeline.at(-1)!.id;
    const outer = await rectangle(editor, "1 mm", "1 mm", "Breite", "Wuerfel");
    const sources = await rectangle(editor, "1 mm + Rahmen", "1 mm + Rahmen", "Fach", "Wuerfel - 2 * Rahmen");
    const scalar = { value: 1, expression: "Spalten" };
    expect(await editor.addShape("pattern", { kind: "rectangular", sources, count1: scalar, direction1: { value: 0, unit: "deg" }, spacing1: { value: 84, unit: "mm", expression: "Fach + Innen" } })).toEqual({ ok: true });
    const frame = editor.getView().profiles.find((p) => p.holes.length === 1)!.key;
    const cell = editor.getView().profiles.find((p) => p.holes.length === 0)!.key;
    await editor.finish();
    expect(sketchFeature(doc(), sketch)!.sketch.patterns).toMatchObject([{ count1: 1, count1Expression: "Spalten", instances: [] }]);
    expect(frame.startsWith(outer.join(","))).toBe(true);
    await run("extrude.create", { sketch, region: frame, distance: `${DEPTH} mm`, operation: "newBody" });
    for (const width of [100, 200, 400, 100]) {
      await set("Breite", `${width} mm`);
      expect(await only(), `${width} mm`).toBeCloseTo(volume(width, 100, simple(width), 1), 4);
    }
    // The compartments themselves as bodies of their own (all of them were taken, so the new ones are as well).
    const { feature } = await run<{ feature: string }>("extrude.create", { sketch, region: cell, distance: `${DEPTH} mm`, operation: "newBody" });
    await set("Breite", "200 mm");
    expect(doc().timeline.find((f) => f.id === feature)).toMatchObject({ regions: [expect.any(String)] });
    // Frame and compartments together are the whole block.
    const filled = (await built()).reduce((sum, b) => sum + b.volume, 0);
    expect(filled).toBeCloseTo(200 * 100 * DEPTH, 3);
    await set("Breite", "100 mm");
    expect(doc().timeline.find((f) => f.id === feature)).not.toHaveProperty("regions");
    await built();
  }, SLOW);

  it("a polygon whose sides are a formula keeps its extrusion when the sides change", async () => {
    await parameter("Ecken", "6", "number");
    const editor = await m.startSketch("xy");
    const sketch = doc().timeline.at(-1)!.id;
    ok(await editor.addShape("polygon", { mode: "inner", sides: { value: 6, expression: "Ecken" }, center: { x: 0, y: 0 }, diameter: { value: 40, unit: "mm" } }));
    await editor.finish();
    await run("extrude.create", { sketch, distance: "10 mm", operation: "newBody" });
    const prism = (n: number): number => ((n * 20 * 20 * Math.sin((2 * Math.PI) / n)) / 2) * 10;
    expect(await only()).toBeCloseTo(prism(6), 4);
    for (const n of [8, 3, 12, 6]) {
      await set("Ecken", String(n));
      expect(await only(), `${n} sides`).toBeCloseTo(prism(n), 4);
    }
  }, SLOW);

  it("holes at the places of a pattern, and a count changed by hand: later steps follow it as they follow a parameter", async () => {
    await set("Breite", "200 mm");
    await parameter("Loecher", "3", "number");
    const { body } = await block();
    const editor = await m.startSketch("xy");
    const sketch = doc().timeline.at(-1)!.id;
    ok(await editor.addCircle({ x: 21, y: 51 }, { value: 4, unit: "mm" }));
    const source = editor.getView().circles[0]!.id;
    ok(await editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: { value: 3, expression: "Loecher" }, direction1: { value: 0, unit: "deg" }, spacing1: { value: 25, unit: "mm" } }));
    await editor.finish();
    const { id: pattern, instances } = sketchFeature(doc(), sketch)!.sketch.patterns![0]!;
    const curves = [source, ...instances.map((i) => i.copies[0]!)];
    const { feature } = await run<{ feature: string }>("hole.create", { points: curves.map((curve) => ({ sketch, curve })), body, diameter: "6 mm", throughAll: true });
    const drilled = (n: number): number => (200 * 100 - n * Math.PI * 9) * DEPTH;
    expect(await only()).toBeCloseTo(drilled(3), 3);
    const places = () => (doc().timeline.find((f) => f.id === feature) as unknown as { placement: { points: unknown[] } }).placement.points.length;
    for (const n of [5, 1, 4]) {
      await set("Loecher", String(n));
      expect([places(), Math.abs((await only()) - drilled(n)) < 1e-3], `${n} holes`).toEqual([n, true]);
    }
    const again = await m.editSketch(sketch);
    const before = doc();
    for (const n of [6, 2]) {
      ok(await again.modify("pattern-edit", { pattern, count1: n }));
      expect(places(), `${n} by hand`).toBe(n);
    }
    // The sketch and the holes go back together, one step per change.
    m.document.undo();
    m.document.undo();
    expect(doc()).toBe(before);
    ok(await again.modify("pattern-edit", { pattern, count1: { value: 6, expression: "Loecher + 2" } }));
    await again.finish();
    expect(await only()).toBeCloseTo(drilled(6), 3);
    // A hole that sits only at a place that goes: both ways refuse it, name the step and change nothing.
    const last = sketchFeature(doc(), sketch)!.sketch.patterns![0]!.instances.at(-1)!.copies[0]!;
    await run("hole.edit", { feature, points: [{ sketch, curve: last }] });
    await built();
    const kept = doc();
    const refusal = { kind: "document", problems: [{ code: "step", step: feature }] };
    const third = await m.editSketch(sketch);
    expect(await third.modify("pattern-edit", { pattern, count1: 2 })).toMatchObject({ ok: false, reason: "invalid", binding: refusal });
    expect(third.getView().circles).toHaveLength(6);
    expect(await m.commands.run("parameter.set", { id: ids.get("Loecher")!, value: "1" })).toMatchObject({ ok: false, error: { details: { reason: "document_invalid", problems: refusal.problems } } });
    expect(doc()).toBe(kept);
    ok(await third.modify("pattern-edit", { pattern, count1: 7 }));
    await third.finish();
  }, SLOW);

  it("a frame keeps its extrusion when the compartments are counted by hand", async () => {
    const editor = await m.startSketch("xy");
    const sketch = doc().timeline.at(-1)!.id;
    await rectangle(editor, "1 mm", "1 mm", "400 mm", "100 mm");
    const sources = await rectangle(editor, "11 mm", "11 mm", "40 mm", "80 mm");
    ok(await editor.addShape("pattern", { kind: "rectangular", sources, count1: 3, direction1: { value: 0, unit: "deg" }, spacing1: { value: 50, unit: "mm" } }));
    const region = editor.getView().profiles.find((p) => p.holes.length === 3)!.key;
    await editor.finish();
    await run("extrude.create", { sketch, region, distance: `${DEPTH} mm`, operation: "newBody" });
    const frame = (n: number): number => (400 * 100 - n * 40 * 80) * DEPTH;
    expect(await only()).toBeCloseTo(frame(3), 3);
    const id = sketchFeature(doc(), sketch)!.sketch.patterns![0]!.id;
    for (const n of [7, 2]) {
      const again = await m.editSketch(sketch);
      ok(await again.modify("pattern-edit", { pattern: id, count1: n }));
      await again.finish();
      expect(await only(), `${n} by hand`).toBeCloseTo(frame(n), 3);
    }
  }, SLOW);
});
