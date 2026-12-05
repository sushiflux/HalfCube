// The scenarios of sketch-copy-links.test.ts and sketch-typed-dimensions.test.ts against the real native engine: what the application puts
// into the document must be accepted by the solver (a copy built like its source, no redundant dimension). Skipped, with the reason in the
// name, when the engine build is missing (tests/unit/engine/helpers/builds.ts).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SketchData } from "../../../app/src/document/types.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { addControlSpline, addFitSpline, mirrorAtL9, mirrorLineSketch, mirrorX, mm, openWith, poleDistance, splineOf, type Opened } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "copies and typed dimensions against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const open = (sketch: SketchData = mirrorLineSketch()): Promise<Opened> => openWith(sketch, realLink(engine));

  describe("deleting a point of a mirrored or patterned spline", () => {
    it.each([["source", 0], ["copy", 1]])("fit point spline, mirrored, point deleted at the %s: the solver takes the result", async (_name, which) => {
      const s = await open();
      const source = await addFitSpline(s);
      await mirrorAtL9(s, [source]);
      const copy = s.now().splines!.find((n) => n.id !== source)!.id;
      const victim = splineOf(s.now(), [source, copy][which]!).fit![2]!.point;
      expect(await s.editor.remove([victim])).toEqual({ ok: true });
      expect(splineOf(s.now(), source).fit).toHaveLength(4);
      expect(splineOf(s.now(), copy).fit).toHaveLength(4);
      // The solver started at the mirror image and kept it there.
      expect(poleDistance(s.now(), source, copy, mirrorX)).toBeLessThan(1e-6);
    });

    it.each([["source", 0], ["copy", 2]])("control point spline, patterned, point deleted at the %s: the solver takes the result", async (_name, which) => {
      const s = await open();
      const source = await addControlSpline(s);
      expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 3, spacing1: mm(100) })).toEqual({ ok: true });
      const copies = s.now().patterns![0]!.instances.flatMap((i) => i.copies);
      const victim = splineOf(s.now(), [source, ...copies][which]!).poles[2]!;
      expect(await s.editor.remove([victim])).toEqual({ ok: true });
      for (const id of [source, ...copies]) expect(splineOf(s.now(), id).poles).toHaveLength(4);
    });

    it("fit point spline, circular pattern, point deleted at the last copy", async () => {
      const s = await open();
      const source = await addFitSpline(s);
      expect(await s.editor.addShape("pattern", { kind: "circular", sources: [source], count1: 4, center: { x: 0, y: -50 } })).toEqual({ ok: true });
      const copies = s.now().patterns![0]!.instances.flatMap((i) => i.copies);
      expect(await s.editor.remove([splineOf(s.now(), copies.at(-1)!).fit![1]!.point])).toEqual({ ok: true });
      for (const id of [source, ...copies]) expect(splineOf(s.now(), id).fit).toHaveLength(4);
    });
  });

  describe("shapes made from fixed points set no dimension of their own", () => {
    /** A rectangle from the origin to (60, 40) with both sides dimensioned: its four corners are fixed. */
    async function fixedRectangle() {
      const s = await open({ points: [], lines: [], circles: [], constraints: [] });
      expect(await s.editor.addShape("rectangle", { corner1: { snap: "@origin" }, corner2: { x: 60, y: 40 } })).toEqual({ ok: true });
      const [l1, l2, l3] = s.now().lines;
      expect(await s.editor.addDimension("distance", [l1!.id], mm(60), { x: 30, y: -8 })).toEqual({ ok: true });
      expect(await s.editor.addDimension("distance", [l2!.id], mm(40), { x: 68, y: 20 })).toEqual({ ok: true });
      return { s, a: l1!.p1, b: l1!.p2, c: l2!.p2, d: l3!.p2 };
    }

    it("a circle through three corners is taken, and a diameter on top of it would be redundant (the reason it sets none)", async () => {
      const { s, a, b, c } = await fixedRectangle();
      expect(await s.editor.addShape("circle3p", { p1: { snap: a }, p2: { snap: b }, p3: { snap: c } })).toEqual({ ok: true });
      const circle = s.now().circles[0]!;
      expect(s.now().constraints.some((k) => "driving" in k && k.refs.includes(circle.id))).toBe(false);
      const extra = await s.editor.addDimension("diameter", [circle.id], mm(2 * circle.radius), { x: 0, y: 0 });
      expect(extra).toMatchObject({ ok: false, reason: "rejected" });
    });

    it("a circle on a diagonal of the rectangle is taken", async () => {
      const { s, a, c } = await fixedRectangle();
      expect(await s.editor.addShape("circle2p", { p1: { snap: a }, p2: { snap: c } })).toEqual({ ok: true });
    });

    // A polygon is one constraint of the kind polygon; an older engine build answers sketch_unsupported for it
    // (nothing is committed). Everything else the engine says about it is a failure, as before.
    const polygonTaken = (outcome: { ok: boolean; reason?: string; problem?: { code: string } }) =>
      outcome.ok || (outcome.reason === "rejected" && outcome.problem?.code === "sketch_unsupported");

    it("an inner polygon whose first corner is held by a corner is taken, with its size not typed", async () => {
      const { s, a, c } = await fixedRectangle();
      const angle = (Math.atan2(40, 60) * 180) / Math.PI;
      expect(polygonTaken(await s.editor.addShape("polygon", { mode: "inner", sides: 6, center: { snap: a }, diameter: mm(2 * Math.hypot(60, 40)), angle, firstCorner: { snap: c }, dimension: false }))).toBe(true);
      // Even with the size given as a typed value the held corner fixes it: no dimension on top.
      expect(polygonTaken(await s.editor.addShape("polygon", { mode: "inner", sides: 5, center: { snap: a }, diameter: mm(2 * Math.hypot(60, 40)), angle, firstCorner: { snap: c } }))).toBe(true);
    });

    it("a polygon on the edge between two corners, and a slot between them, are taken with a size that was not typed", async () => {
      const { s, a, b } = await fixedRectangle();
      expect(polygonTaken(await s.editor.addShape("polygon", { mode: "edge", sides: 6, from: { snap: a }, to: { snap: b }, length: mm(60), dimension: false }))).toBe(true);
      expect(await s.editor.addShape("slot", { kind: "straight", c1: { snap: a }, c2: { snap: b }, width: mm(8), dimension: false })).toEqual({ ok: true });
    });
  });

  describe("the line type of a source and its copies", () => {
    async function patternedLine() {
      const s = await open();
      expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } })).toEqual({ ok: true });
      const source = s.now().lines.find((l) => l.id !== "l9")!.id;
      expect(await s.editor.addShape("pattern", { kind: "rectangular", sources: [source], count1: 3, spacing1: mm(100) })).toEqual({ ok: true });
      const copies = s.now().patterns![0]!.instances.flatMap((i) => i.copies);
      return { s, source, copies };
    }

    it.each([["source", 0], ["copy", 1]])("a centre line set at the %s of a pattern is taken", async (_name, which) => {
      const { s, source, copies } = await patternedLine();
      expect(await s.editor.setLineType([[source, ...copies][which]!], "centerline")).toEqual({ ok: true });
      expect(s.now().lines.filter((l) => l.role === "centerline")).toHaveLength(3);
    });

    it("a centre line set at the mirror image of a mirrored line is taken", async () => {
      const s = await open();
      await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 30, y: 5 } });
      const source = s.now().lines.find((l) => l.id !== "l9")!.id;
      await mirrorAtL9(s, [source]);
      const copy = s.now().lines.find((l) => l.id !== "l9" && l.id !== source)!.id;
      expect(await s.editor.setLineType([copy], "centerline")).toEqual({ ok: true });
      expect(s.now().lines.filter((l) => l.role === "centerline").map((l) => l.id).sort()).toEqual([source, copy].sort());
    });
  });

  // The last test of the file: every command sent above and every answer got matched the protocol schema.
  it("sent and received nothing the protocol schema refuses", () => {
    expect(engine.schemaErrors).toEqual([]);
  });
});
