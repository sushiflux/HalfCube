// The copies of a pattern are laid at the images of their sources before the engine is sent a sketch (layPatternCopies, used by forEngine).
// A formula that follows a changed parameter changes the numbers of a pattern and leaves the points of the document where they were; the
// solver then starts at the old places and moves the source along with the copies. Stand-in solver here; the real engine in
// sketch-pattern-parameter-engine.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { addParameter, setParameterValue } from "../../../app/src/document/parameters.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import { forEngine } from "../../../app/src/model/engine-input.ts";
import { layPatternCopies } from "../../../app/src/model/sketch-relations.ts";
import { document } from "../../fixtures/engine/cases.ts";
import { mirrorLineSketch, mm, openWith, type Opened } from "./copy-fixture.ts";

let s: Opened;
beforeEach(async () => {
  s = await openWith(mirrorLineSketch());
  addParameter(s.store, "b", "30 mm");
  addParameter(s.store, "w", "90°", "angle");
});

const parameterId = (name: string): string => s.store.getSnapshot().parameters.find((p) => p.name === name)!.id;
const at = (sk: SketchData, id: string) => {
  const p = sk.points.find((q) => q.id === id)!;
  return [p.x, p.y];
};
const lineEnds = (sk: SketchData, id: string) => {
  const l = sk.lines.find((q) => q.id === id)!;
  return [at(sk, l.p1), at(sk, l.p2)];
};
async function patternedLine(input: Record<string, unknown>) {
  await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } });
  const source = s.now().lines.find((l) => l.id !== "l9")!.id;
  const out = await s.editor.addShape("pattern", { sources: [source], ...input } as never);
  expect(out).toEqual({ ok: true });
  return { source, copies: s.now().patterns![0]!.instances.map((i) => i.copies[0]!) };
}

describe("layPatternCopies", () => {
  it("leaves a sketch whose copies are at their images as the very same object", async () => {
    await patternedLine({ kind: "rectangular", count1: 3, spacing1: mm(30) });
    const sketch = s.now();
    expect(layPatternCopies(sketch)).toBe(sketch);
    expect(layPatternCopies(mirrorLineSketch()).points).toHaveLength(2);
  });

  it("puts the copies of a rectangular pattern at the new spacing, in both directions, and never moves a source", async () => {
    const { source, copies } = await patternedLine({ kind: "rectangular", count1: 2, count2: 2, spacing1: { value: 30, unit: "mm", expression: "b" } });
    expect(setParameterValue(s.store, parameterId("b"), "20 mm")).toMatchObject({ ok: true });
    const laid = layPatternCopies(s.now());
    expect(lineEnds(laid, source)).toEqual([[10, 0], [30, 5]]);
    // The instances are [0,1], [1,0], [1,1]: direction 1 along u, direction 2 a quarter turn on, both 20 mm.
    const starts = copies.map((c) => lineEnds(laid, c)[0]!);
    [[10, 20], [30, 0], [30, 20]].forEach(([x, y], k) => {
      expect(starts[k]![0]).toBeCloseTo(x!, 9);
      expect(starts[k]![1]).toBeCloseTo(y!, 9);
    });
    // The document itself is not touched.
    expect(lineEnds(s.now(), copies[0]!)[0]![1]).toBe(30);
  });

  it("turns the copies of a circular pattern to a new angle", async () => {
    const { copies } = await patternedLine({ kind: "circular", count1: 3, center: { x: 0, y: 0 }, angle: { value: 90, unit: "deg", expression: "w" } });
    expect(setParameterValue(s.store, parameterId("w"), "180°")).toMatchObject({ ok: true });
    const laid = layPatternCopies(s.now());
    // 180 degrees over three places: the last copy is the source turned by 180, the first by 90.
    const [first, last] = copies.map((c) => lineEnds(laid, c)[0]!);
    expect(first![0]).toBeCloseTo(0, 9);
    expect(first![1]).toBeCloseTo(10, 9);
    expect(last![0]).toBeCloseTo(-10, 9);
    expect(last![1]).toBeCloseTo(0, 9);
  });

  it("leaves suppressed places and patterns that lack a number alone", async () => {
    const { copies } = await patternedLine({ kind: "rectangular", count1: 3, spacing1: mm(30) });
    expect(await s.editor.remove([s.now().lines.find((l) => l.id === copies[0])!.p1])).toEqual({ ok: true });
    const sketch = s.now();
    expect(sketch.patterns![0]!.instances[0]!.suppressed).toBe(true);
    expect(layPatternCopies(sketch)).toBe(sketch);
    const bare: SketchData = { ...sketch, patterns: sketch.patterns!.map((p) => ({ ...p, spacing1: undefined as never })) };
    expect(layPatternCopies(bare)).toBe(bare);
  });
});

describe("layPatternCopies, in the order the patterns need", () => {
  it("a circular pattern about the origin follows its angle", async () => {
    const { copies } = await patternedLine({ kind: "circular", count1: 2, center: { snap: "@origin" }, angle: { value: 90, unit: "deg", expression: "w" } });
    expect(setParameterValue(s.store, parameterId("w"), "180°")).toMatchObject({ ok: true });
    const laid = layPatternCopies(s.now());
    const [x, y] = lineEnds(laid, copies[0]!)[0]!;
    expect(x).toBeCloseTo(-10, 9);
    expect(y).toBeCloseTo(0, 9);
  });

  /** A rectangular pattern of a point (spacing b) whose copy is the centre of a circular pattern of a line (180 degrees). */
  async function chained() {
    await s.editor.addShape("point", { at: { x: 10, y: 0 } });
    const point = s.now().points.find((p) => p.id !== "p8" && p.id !== "p9")!.id;
    await s.editor.addShape("pattern", { kind: "rectangular", sources: [point], count1: 2, spacing1: { value: 30, unit: "mm", expression: "b" } });
    const centre = s.now().patterns![0]!.instances[0]!.copies[0]!;
    await s.editor.addShape("line", { a: { x: 50, y: 5 }, b: { x: 60, y: 5 } });
    const source = s.now().lines.find((l) => l.id !== "l9")!.id;
    expect(await s.editor.addShape("pattern", { kind: "circular", sources: [source], count1: 2, center: { snap: centre }, angle: { value: 180, unit: "deg" } })).toEqual({ ok: true });
    const copy = s.now().patterns![1]!.instances[0]!.copies[0]!;
    expect(setParameterValue(s.store, parameterId("b"), "20 mm")).toMatchObject({ ok: true });
    return { copy, centre, patterns: s.now().patterns! };
  }

  it("a pattern about a copy of another pattern is turned about the copy where it lies now, whichever pattern comes first in the sketch", async () => {
    const { copy, centre, patterns } = await chained();
    for (const order of [patterns, [...patterns].reverse()]) {
      const laid = layPatternCopies({ ...s.now(), patterns: order });
      // The centre moved from 40 to 30; the line from (50, 5)-(60, 5) turned by 180 degrees about it is (10, -5)-(0, -5).
      expect(at(laid, centre)).toEqual([30, 0]);
      const [from, to] = lineEnds(laid, copy);
      expect(from![0]).toBeCloseTo(10, 9);
      expect(from![1]).toBeCloseTo(-5, 9);
      expect(to![0]).toBeCloseTo(0, 9);
      expect(to![1]).toBeCloseTo(-5, 9);
    }
  });

  it("takes a sketch of thousands of curves at once: one lookup, not one per copy", () => {
    const lines = 4900;
    const points = Array.from({ length: 2 * lines }, (_, i) => ({ id: `p${i}`, x: i, y: 0 }));
    const sketch: SketchData = {
      points,
      lines: Array.from({ length: lines }, (_, i) => ({ id: `l${i}`, p1: `p${2 * i}`, p2: `p${2 * i + 1}`, construction: false })),
      circles: [],
      constraints: [],
      patterns: [
        {
          id: "m1",
          kind: "rectangular",
          sources: ["l0"],
          count1: 400,
          direction1: { value: 0, unit: "deg" },
          spacing1: { value: 10, unit: "mm" },
          instances: Array.from({ length: 399 }, (_, i) => ({ index: [i + 1, 0], copies: [`l${i + 1}`] })),
        },
      ],
    };
    const started = performance.now();
    const laid = layPatternCopies(sketch);
    expect(performance.now() - started).toBeLessThan(500);
    expect(laid).not.toBe(sketch);
  });
});

describe("what the engine is sent", () => {
  it("is the sketch with its copies laid, in a solve and in a model sync, with the formulas taken out", async () => {
    const { copies } = await patternedLine({ kind: "rectangular", count1: 3, spacing1: { value: 30, unit: "mm", expression: "b" } });
    setParameterValue(s.store, parameterId("b"), "20 mm");
    const doc = s.store.getSnapshot();
    const sync = forEngine({ type: "model.sync", id: 1, revision: 1, document: doc, purpose: "commit" } as never) as unknown as { document: typeof doc };
    const sent = sync.document.timeline.find((f) => f.type === "sketch")!;
    expect(sent.type === "sketch" && sent.sketch.points.find((p) => p.id === s.now().lines.find((l) => l.id === copies[1])!.p1)).toMatchObject({ x: 50, y: 0 });
    expect(JSON.stringify(sync.document)).not.toContain('"expression":"b"');
    const solve = forEngine({ type: "sketch.solve", id: 2, sketch: s.now(), plane: doc.timeline.find((f) => f.type === "sketch")!.type === "sketch" ? { kind: "originPlane", plane: "xy" } : undefined } as never) as unknown as { sketch: SketchData };
    expect(at(solve.sketch, s.now().lines.find((l) => l.id === copies[0])!.p1)).toEqual([30, 0]);
    // A document without patterns is passed on as it is.
    const plain = document(mirrorLineSketch());
    expect(forEngine({ type: "model.sync", id: 3, revision: 1, document: plain, purpose: "commit" } as never)).toMatchObject({ document: plain });
  });
});
