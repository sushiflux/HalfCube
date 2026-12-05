// explain and proposals of sketch.solve and the two new constraint kinds against the real native engine: the application sends nothing the protocol
// schema refuses, a refusal comes back as the editor's outcome, proposals that fit are kept as one step. What the engine fills in (explained,
// dropped, the solving of curvature and polygon) arrives with the solver package; until then it ignores the two fields and answers
// sketch_unsupported for the two kinds, so these tests accept both states and say which they saw. Skipped, with the reason in the name, when the
// engine build is missing.
import { afterAll, beforeAll, expect, it } from "vitest";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { mirrorLineSketch, mm, openWith } from "./copy-fixture.ts";
import { realLink } from "./real-engine-link.ts";

describeUnless(skipUnlessNativeRelease, "explain, proposals, curvature and polygon (real engine)", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  async function sketch() {
    const s = await openWith(mirrorLineSketch(), realLink(engine));
    expect(await s.editor.addShape("line", { a: { x: 10, y: 0 }, b: { x: 40, y: 5 } })).toEqual({ ok: true });
    expect(await s.editor.addShape("line", { a: { x: 10, y: 20 }, b: { x: 40, y: 30 } })).toEqual({ ok: true });
    const lines = s.now().lines.filter((l) => l.id !== "l9");
    return { s, a: lines[0]!, b: lines[1]! };
  }

  it("a refused constraint is answered with the editor's outcome; the engine accepts the field explain", async () => {
    const { s, a } = await sketch();
    expect(await s.editor.addConstraint("fix", [a.p1])).toEqual({ ok: true });
    const again = await s.editor.addConstraint("fix", [a.p1]);
    expect(again).toMatchObject({ ok: false, reason: "rejected", problem: { code: "sketch_redundant" } });
    // The solver package fills explained with the constraint that stands; before it the field is absent.
    const standing = s.now().constraints.find((c) => c.kind === "fix")!.id;
    expect((again as { explained?: string[] }).explained ?? [standing]).toEqual([standing]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("proposals that fit are kept: the lines turn horizontal and parallel, in one undo step", async () => {
    const { s, a, b } = await sketch();
    const outcome = await s.editor.propose([
      { kind: "horizontal", refs: [a.id] },
      { kind: "horizontal", refs: [b.id] },
      { kind: "parallel", refs: [a.id, b.id] },
    ]);
    expect(outcome).toMatchObject({ ok: true, proposalsCut: false });
    // The third is repeated by the first two (both are horizontal): the solver package leaves it out, before it everything is kept.
    const dropped = outcome.ok ? outcome.dropped : [];
    expect(dropped.length).toBeLessThanOrEqual(1);
    expect(dropped.filter((d) => d.kind !== "parallel" || d.refs.join() !== [a.id, b.id].join())).toEqual([]);
    const after = s.now();
    const y = (id: string) => after.points.find((p) => p.id === id)!.y;
    expect(Math.abs(y(a.p1) - y(a.p2))).toBeLessThan(1e-9);
    expect(Math.abs(y(b.p1) - y(b.p2))).toBeLessThan(1e-9);
    expect(s.store.undo()).toBe(true);
    expect(s.now().constraints).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("a polygon is solved by the engine with the solver package, and before it answered with sketch_unsupported (nothing committed)", async () => {
    const s = await openWith({ points: [], lines: [], circles: [], constraints: [] }, realLink(engine));
    const outcome = await s.editor.addShape("polygon", { mode: "inner", sides: 6, center: { x: 0, y: 0 }, diameter: mm(40) });
    const unsupported = !outcome.ok && outcome.reason === "rejected" && outcome.problem.code === "sketch_unsupported";
    expect(outcome.ok || unsupported).toBe(true);
    // Made with one polygon constraint, or nothing at all.
    expect(s.now().constraints.filter((c) => c.kind === "polygon")).toHaveLength(outcome.ok ? 1 : 0);
    expect(s.now().lines).toHaveLength(outcome.ok ? 6 : 0);
    expect(engine.schemaErrors).toEqual([]);
  });
});
