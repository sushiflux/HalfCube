// "Set constraints automatically" against the real native engine: the rules of model/auto-constrain.ts find constraints on freely drawn lines, the
// engine checks them (sketch.solve with proposals) and the sketch ends up solved with exactly what was kept, as one undo step. The second case
// has a driving dimension that the rules do not know about: the engine drops the proposals that contradict it instead of failing the whole run.
// Skipped, with the reason in the name, when the engine build is missing.
import { afterAll, beforeAll, expect, it } from "vitest";
import { autoConstrainSketch } from "../../../app/src/model/auto-constrain-run.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

type Pt = [number, number];

describeUnless(skipUnlessNativeRelease, "automatic constraints (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  async function drawn(points: Pt[], closed: boolean) {
    const s = await openWith({ points: [], lines: [], circles: [], constraints: [] }, realLink(engine));
    const n = points.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = points[i]!;
      const b = points[(i + 1) % n]!;
      expect(await s.editor.addShape("line", { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } })).toEqual({ ok: true });
    }
    return s;
  }

  const rotate = (p: Pt, deg: number): Pt => {
    const r = (deg * Math.PI) / 180;
    return [p[0] * Math.cos(r) - p[1] * Math.sin(r), p[0] * Math.sin(r) + p[1] * Math.cos(r)];
  };

  it("a free rectangle gets its corners and sides straightened, everything is kept, one undo step takes it back, a second run finds nothing", async () => {
    const s = await drawn([[0, 0], [80, 0.1], [80.01, 40], [0, 40.02]], true);
    const outcome = await autoConstrainSketch(s.editor);
    expect(outcome).toMatchObject({ ok: true, found: 8, dropped: [], proposalsCut: false });
    const after = s.now();
    expect(after.constraints.map((c) => c.kind).sort()).toEqual(["coincident", "coincident", "coincident", "coincident", "horizontal", "horizontal", "vertical", "vertical"]);
    // The solver moved the lines onto the axes: every horizontal side has one y, every vertical side one x.
    for (const c of after.constraints.filter((k) => k.kind === "horizontal" || k.kind === "vertical")) {
      const line = after.lines.find((l) => l.id === c.refs[0])!;
      const p1 = after.points.find((p) => p.id === line.p1)!;
      const p2 = after.points.find((p) => p.id === line.p2)!;
      expect(Math.abs(c.kind === "horizontal" ? p1.y - p2.y : p1.x - p2.x)).toBeLessThan(1e-9);
    }
    const again = await autoConstrainSketch(s.editor);
    expect(again).toMatchObject({ ok: true, found: 0 });
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a free rectangle turned by 30 degrees gets perpendicular sides and none the engine has to call redundant", async () => {
    const corners = ([[0, 0], [80, 0], [80, 40], [0, 40]] as Pt[]).map((p, i): Pt => {
      const q = rotate(p, 30);
      // A little noise inside the tolerances, so the sketch is "almost" a rectangle.
      return [q[0] + (i === 2 ? 0.02 : 0), q[1]];
    });
    const s = await drawn(corners, true);
    const outcome = await autoConstrainSketch(s.editor);
    expect(outcome).toMatchObject({ ok: true, dropped: [], proposalsCut: false });
    const kinds = s.now().constraints.map((c) => c.kind);
    expect(kinds.filter((k) => k === "coincident")).toHaveLength(4);
    expect(kinds.filter((k) => k === "perpendicular")).toHaveLength(3);
    expect(kinds).not.toContain("horizontal");
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a driving dimension the rules do not know about wins: the proposal that contradicts it is dropped, the others stay", async () => {
    // Two nearly horizontal lines; the rise of the first one (0.2 mm) is fixed by a driving dimension, so "horizontal" cannot hold for it.
    const s = await drawn([[0, 0], [50, 0.2]], false);
    expect(await s.editor.addShape("line", { a: { x: 0, y: 20 }, b: { x: 50, y: 20.1 } })).toEqual({ ok: true });
    const [l1, l2] = s.now().lines;
    expect(await s.editor.addDimension("distanceY", [l1!.p1, l1!.p2], null, { x: 55, y: 0 })).toEqual({ ok: true });
    const before = s.now().constraints.length;
    const outcome = await autoConstrainSketch(s.editor);
    expect(outcome).toMatchObject({ ok: true, found: 2, proposalsCut: false });
    if (!outcome.ok) return;
    expect(outcome.dropped).toEqual([{ kind: "horizontal", refs: [l1!.id] }]);
    expect(outcome.added).toHaveLength(1);
    expect(s.now().constraints.map((c) => [c.kind, c.refs.join()])).toContainEqual(["horizontal", l2!.id]);
    expect(s.now().constraints).toHaveLength(before + 1);
    // One undo step takes back what was kept; the dimension stays.
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints).toHaveLength(before);
    expect(engine.schemaErrors).toEqual([]);
  });
});
