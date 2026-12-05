// Deleting a point of a spline that is mirrored or patterned (the removal hook of model/sketch-shapes/spline.ts) and changing the line type of
// something that has copies (model/sketch-linetype.ts). The engine wants a copy built like its source, so a change that touches one
// of them must reach all of them; these tests check the document that results against that rule (the stand-in engine solves where the
// sketch is). The same scenarios against the real engine are in sketch-copy-links-engine.test.ts.
import { beforeEach, describe, expect, it } from "vitest";
import { copyGroups } from "../../../app/src/model/sketch-relations.ts";
import type { SketchData } from "../../../app/src/document/types.ts";
import {
  addControlSpline,
  addFitSpline,
  congruenceProblems,
  mirrorAtL9,
  mirrorLineSketch,
  mirrorX,
  mm,
  openWith,
  poleDistance,
  splineOf,
  type Opened,
} from "./copy-fixture.ts";

let s: Opened;
beforeEach(async () => {
  s = await openWith(mirrorLineSketch());
});

/** The id of the spline that is new since `known`. */
const newSpline = (sk: SketchData, known: readonly string[]): string => sk.splines!.find((n) => !known.includes(n.id))!.id;

describe("a mirrored fit point spline", () => {
  async function mirrored() {
    const source = await addFitSpline(s);
    await mirrorAtL9(s, [source]);
    const copy = newSpline(s.now(), [source]);
    return { source, copy };
  }

  it("loses the same fit point in the copy when the point of the source is deleted, and stays tied to it", async () => {
    const { source, copy } = await mirrored();
    const victim = splineOf(s.now(), source).fit![2]!.point;
    expect(await s.editor.remove([victim])).toEqual({ ok: true });
    const sk = s.now();
    expect(splineOf(sk, source).fit).toHaveLength(4);
    expect(splineOf(sk, copy).fit).toHaveLength(4);
    expect(congruenceProblems(sk, source, copy)).toEqual([]);
    // The tie is still there, and the copy lies on the mirror image of the rebuilt source.
    expect(sk.constraints).toEqual([{ id: expect.any(String), kind: "symmetric", refs: [source, copy, "l9"] }]);
    expect(poleDistance(sk, source, copy, mirrorX)).toBeLessThan(1e-6);
    expect(copyGroups(sk)).toEqual([[source, copy]]);
  });

  it("does the same when the point of the copy is deleted: the source loses the fit point at that place", async () => {
    const { source, copy } = await mirrored();
    const before = splineOf(s.now(), source).fit!.map((f) => f.point);
    const victim = splineOf(s.now(), copy).fit![3]!.point;
    expect(await s.editor.remove([victim])).toEqual({ ok: true });
    const sk = s.now();
    expect(splineOf(sk, source).fit).toHaveLength(4);
    expect(splineOf(sk, copy).fit).toHaveLength(4);
    // The point that fell out of the source is the one at the same place (fit point 3).
    expect(splineOf(sk, source).fit!.map((f) => f.point)).toEqual([before[0], before[1], before[2], before[4]]);
    expect(congruenceProblems(sk, source, copy)).toEqual([]);
    expect(poleDistance(sk, source, copy, mirrorX)).toBeLessThan(1e-6);
  });

  it("takes the same fit point in both when each is hit once in one deletion", async () => {
    const { source, copy } = await mirrored();
    const sk0 = s.now();
    expect(await s.editor.remove([splineOf(sk0, source).fit![1]!.point, splineOf(sk0, copy).fit![3]!.point])).toEqual({ ok: true });
    const sk = s.now();
    expect(splineOf(sk, source).fit).toHaveLength(3);
    expect(splineOf(sk, copy).fit).toHaveLength(3);
    expect(congruenceProblems(sk, source, copy)).toEqual([]);
    expect(poleDistance(sk, source, copy, mirrorX)).toBeLessThan(1e-6);
  });

  it("an end point takes the spline it belongs to and no other; the copy stays as a plain spline without its tie", async () => {
    const { source, copy } = await mirrored();
    const end = splineOf(s.now(), source).fit![0]!.point;
    expect(await s.editor.remove([end])).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.splines!.map((n) => n.id)).toEqual([copy]);
    expect(sk.constraints).toEqual([]);
    expect(splineOf(sk, copy).fit).toHaveLength(5);
  });

  it("the copy loses what the source loses, down to two fit points", async () => {
    const source = await addFitSpline(s, [{ x: 10, y: 0 }, { x: 30, y: 20 }, { x: 50, y: 0 }]);
    await mirrorAtL9(s, [source]);
    const copy = newSpline(s.now(), [source]);
    expect(await s.editor.remove([splineOf(s.now(), source).fit![1]!.point])).toEqual({ ok: true });
    const sk = s.now();
    expect(splineOf(sk, source).fit).toHaveLength(2);
    expect(splineOf(sk, copy).fit).toHaveLength(2);
    expect(congruenceProblems(sk, source, copy)).toEqual([]);
  });
});

describe("a mirrored control point spline", () => {
  it("loses the pole at the same place in the source and the copy, whichever the deletion starts at", async () => {
    for (const startAt of ["source", "copy"] as const) {
      s = await openWith(mirrorLineSketch());
      const source = await addControlSpline(s);
      await mirrorAtL9(s, [source]);
      const copy = newSpline(s.now(), [source]);
      const victim = splineOf(s.now(), startAt === "source" ? source : copy).poles[2]!;
      expect(await s.editor.remove([victim])).toEqual({ ok: true });
      const sk = s.now();
      expect(splineOf(sk, source).poles).toHaveLength(4);
      expect(splineOf(sk, copy).poles).toHaveLength(4);
      expect(congruenceProblems(sk, source, copy)).toEqual([]);
      expect(poleDistance(sk, source, copy, mirrorX)).toBeLessThan(1e-6);
      expect(sk.constraints).toHaveLength(1);
    }
  });
});

describe("a patterned spline", () => {
  const rectangular = { kind: "rectangular" as const, count1: 3, spacing1: mm(100) };

  async function patterned(make: (source: string) => Promise<void>) {
    const source = await addFitSpline(s);
    await make(source);
    const sk = s.now();
    const copies = sk.patterns![0]!.instances.flatMap((i) => i.copies);
    return { source, copies };
  }

  it("loses the same fit point in every copy when the point of the source is deleted", async () => {
    const { source, copies } = await patterned(async (n) => { await s.editor.addShape("pattern", { ...rectangular, sources: [n] }); });
    expect(copies).toHaveLength(2);
    expect(await s.editor.remove([splineOf(s.now(), source).fit![2]!.point])).toEqual({ ok: true });
    const sk = s.now();
    for (const c of copies) {
      expect(splineOf(sk, c).fit).toHaveLength(4);
      expect(congruenceProblems(sk, source, c)).toEqual([]);
      // The copy of the second instance is two spacings away.
      const dx = c === copies[0] ? 100 : 200;
      expect(poleDistance(sk, source, c, (p) => ({ x: p.x + dx, y: p.y }))).toBeLessThan(1e-6);
    }
    expect(splineOf(sk, source).fit).toHaveLength(4);
    // The pattern is still there with both instances.
    expect(sk.patterns![0]!.instances.map((i) => i.copies)).toEqual([[copies[0]], [copies[1]]]);
    expect(sk.patterns![0]!.instances.some((i) => i.suppressed)).toBe(false);
  });

  it("loses it in the source and the other copies when the point of a copy is deleted", async () => {
    const { source, copies } = await patterned(async (n) => { await s.editor.addShape("pattern", { ...rectangular, sources: [n] }); });
    expect(await s.editor.remove([splineOf(s.now(), copies[1]!).fit![1]!.point])).toEqual({ ok: true });
    const sk = s.now();
    for (const id of [source, ...copies]) expect(splineOf(sk, id).fit).toHaveLength(4);
    for (const c of copies) expect(congruenceProblems(sk, source, c)).toEqual([]);
    expect(sk.patterns![0]!.instances.some((i) => i.suppressed)).toBe(false);
  });

  it("works for a circular pattern too", async () => {
    const { source, copies } = await patterned(async (n) => { await s.editor.addShape("pattern", { kind: "circular", sources: [n], count1: 4, center: { x: 0, y: -50 } }); });
    expect(copies).toHaveLength(3);
    expect(await s.editor.remove([splineOf(s.now(), copies[2]!).fit![3]!.point])).toEqual({ ok: true });
    const sk = s.now();
    for (const id of [source, ...copies]) expect(splineOf(sk, id).fit).toHaveLength(4);
    for (const c of copies) expect(congruenceProblems(sk, source, c)).toEqual([]);
  });

  it("works for a control point spline in a pattern", async () => {
    s = await openWith(mirrorLineSketch());
    const source = await addControlSpline(s);
    await s.editor.addShape("pattern", { ...rectangular, sources: [source] });
    const copies = s.now().patterns![0]!.instances.flatMap((i) => i.copies);
    expect(await s.editor.remove([splineOf(s.now(), copies[0]!).poles[1]!])).toEqual({ ok: true });
    const sk = s.now();
    for (const id of [source, ...copies]) expect(splineOf(sk, id).poles).toHaveLength(4);
    for (const c of copies) expect(congruenceProblems(sk, source, c)).toEqual([]);
  });

  it("an end point of the source takes the source, and with it the pattern; the copies stay as plain splines", async () => {
    const { source, copies } = await patterned(async (n) => { await s.editor.addShape("pattern", { ...rectangular, sources: [n] }); });
    expect(await s.editor.remove([splineOf(s.now(), source).fit![4]!.point])).toEqual({ ok: true });
    const sk = s.now();
    expect(sk.patterns).toBeUndefined();
    expect(sk.splines!.map((n) => n.id)).toEqual(copies);
    for (const c of copies) expect(splineOf(sk, c).fit).toHaveLength(5);
  });
});

describe("a spline that is mirrored and patterned, in any order", () => {
  it("a pattern of a source and its mirror image: one deletion anywhere reaches all of them", async () => {
    const source = await addFitSpline(s);
    await mirrorAtL9(s, [source]);
    const mirror = newSpline(s.now(), [source]);
    expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [source, mirror], count1: 2, direction1: { value: 90, unit: "deg" }, spacing1: mm(40) })).toEqual({ ok: true });
    const sk0 = s.now();
    const all = sk0.splines!.map((n) => n.id);
    expect(all).toHaveLength(4);
    expect(copyGroups(sk0).map((g) => g.length)).toEqual([4]);
    // Delete at the pattern copy of the mirror image.
    const copyOfMirror = sk0.patterns![0]!.instances[0]!.copies[1]!;
    expect(await s.editor.remove([splineOf(sk0, copyOfMirror).fit![2]!.point])).toEqual({ ok: true });
    const sk = s.now();
    for (const id of all) expect(splineOf(sk, id).fit).toHaveLength(4);
    for (const id of all.slice(1)) expect(congruenceProblems(sk, all[0]!, id)).toEqual([]);
    expect(sk.patterns![0]!.instances[0]!.suppressed).toBeUndefined();
    expect(sk.constraints.filter((c) => c.kind === "symmetric")).toHaveLength(1);
  });

  it("a mirror image of the source of a pattern: deleting at the source reaches the pattern copies and the mirror image", async () => {
    const source = await addFitSpline(s);
    await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 2, direction1: { value: 90, unit: "deg" }, spacing1: mm(40) });
    await mirrorAtL9(s, [source]);
    const sk0 = s.now();
    const all = sk0.splines!.map((n) => n.id);
    expect(all).toHaveLength(3);
    expect(await s.editor.remove([splineOf(sk0, source).fit![1]!.point])).toEqual({ ok: true });
    const sk = s.now();
    for (const id of all) expect(splineOf(sk, id).fit).toHaveLength(4);
    for (const id of all.slice(1)) expect(congruenceProblems(sk, all[0]!, id)).toEqual([]);
  });
});

describe("the groups of copies", () => {
  it("lists a source with its mirror images and pattern copies, and nothing for a curve without copies", async () => {
    const a = await addFitSpline(s);
    const b = await addFitSpline(s, [{ x: 10, y: 50 }, { x: 30, y: 60 }, { x: 50, y: 50 }]);
    await mirrorAtL9(s, [a]);
    const sk = s.now();
    const copy = sk.splines!.find((n) => n.id !== a && n.id !== b)!.id;
    expect(copyGroups(sk)).toEqual([[a, copy]]);
    expect(copyGroups(sk).flat()).not.toContain(b);
  });
});

// ------------------------------------------------------------------------------------------------ line type

describe("the line type of a source and its copies", () => {
  /** A line from (10, 0) to (30, 5) and a circle, both mirrored at l9. */
  async function mirroredLine() {
    const out = await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } });
    expect(out).toEqual({ ok: true });
    const source = s.now().lines.find((l) => l.id !== "l9")!.id;
    await mirrorAtL9(s, [source]);
    const copy = s.now().lines.find((l) => l.id !== "l9" && l.id !== source)!.id;
    return { source, copy };
  }
  const kindOf = (sk: SketchData, id: string) => {
    const l = sk.lines.find((x) => x.id === id)!;
    return { construction: l.construction, role: l.role };
  };

  it("a centre line set on the source makes the mirror image a centre line", async () => {
    const { source, copy } = await mirroredLine();
    expect(await s.editor.setLineType([source], "centerline")).toEqual({ ok: true });
    expect(kindOf(s.now(), source)).toEqual({ construction: true, role: "centerline" });
    expect(kindOf(s.now(), copy)).toEqual({ construction: true, role: "centerline" });
  });

  it("set on the copy it reaches the source, and back to normal takes the role from both", async () => {
    const { source, copy } = await mirroredLine();
    await s.editor.setLineType([copy], "centerline");
    expect(kindOf(s.now(), source)).toEqual({ construction: true, role: "centerline" });
    await s.editor.setLineType([copy], "normal");
    expect(kindOf(s.now(), source)).toEqual({ construction: false, role: undefined });
    expect(kindOf(s.now(), copy)).toEqual({ construction: false, role: undefined });
    await s.editor.setLineType([source], "construction");
    expect(kindOf(s.now(), copy)).toEqual({ construction: true, role: undefined });
  });

  describe("a pattern", () => {
    async function patternedLine() {
      const { source } = await mirroredLine();
      await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 3, spacing1: mm(100) });
      const copies = s.now().patterns![0]!.instances.flatMap((i) => i.copies);
      expect(copies).toHaveLength(2);
      return { source, copies };
    }

    it.each([["the source", 0], ["a copy", 2]])("a centre line set on %s reaches the source and every copy, in one undo step", async (_name, which) => {
      const { source, copies } = await patternedLine();
      const named = [source, ...copies][which]!;
      expect(await s.editor.setLineType([named], "centerline")).toEqual({ ok: true });
      for (const id of [source, ...copies]) expect(kindOf(s.now(), id)).toEqual({ construction: true, role: "centerline" });
      // The mirror line is no copy of anything.
      expect(kindOf(s.now(), "l9")).toEqual({ construction: false, role: undefined });
      expect(s.store.undo()).toBe(true);
      for (const id of [source, ...copies]) expect(kindOf(s.now(), id)).toEqual({ construction: false, role: undefined });
    });

    it("the mirror image of the source comes along, and the copies of the pattern with it", async () => {
      const { source, copies } = await patternedLine();
      const mirrorImage = s.now().lines.find((l) => l.id !== "l9" && l.id !== source && !copies.includes(l.id))!.id;
      await s.editor.setLineType([mirrorImage], "construction");
      for (const id of [source, mirrorImage, ...copies]) expect(kindOf(s.now(), id)).toEqual({ construction: true, role: undefined });
    });
  });

  it("changes a circle and its pattern copies together, and a curve without copies alone", async () => {
    await s.editor.addShape("circle", { center: { x: 20, y: 20 }, diameter: mm(10) });
    await s.editor.addShape("circle", { center: { x: 20, y: 60 }, diameter: mm(10) });
    const [a, b] = s.now().circles.map((c) => c.id);
    await s.editor.addShape("pattern", { kind: "rectangular", sources: [a!], count1: 2, spacing1: mm(100) });
    const copy = s.now().patterns![0]!.instances[0]!.copies[0]!;
    expect(await s.editor.setLineType([copy], "construction")).toEqual({ ok: true });
    const construction = (id: string) => s.now().circles.find((c) => c.id === id)!.construction;
    expect(construction(a!)).toBe(true);
    expect(construction(copy)).toBe(true);
    expect(construction(b!)).toBe(false);
  });

  it("leaves a sketch without copies as it was, and says nothing new for a curve that cannot be a centre line", async () => {
    await s.editor.addShape("circle", { center: { x: 20, y: 20 }, diameter: mm(10) });
    const id = s.now().circles[0]!.id;
    expect(await s.editor.setLineType([id], "centerline")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringContaining("Only a line can be a centre line") });
  });
});
