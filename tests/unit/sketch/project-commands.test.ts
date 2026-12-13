// The projections of a sketch through the real model layer and the commands sketch.project, sketch.intersect, sketch.projection.unlink and
// sketch.projection.remove: one undo step each, the refusals, the projected geometry every solve carries (also on an origin plane), and undo of a
// projection while the sketch is open. The stand-in engine of the command tests answers every sketch step with a frame and the projected
// geometry its projections would give (one line per edge source, one point per body source), tagged with where it came from.
import { describe, expect, it } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { ProjectedGeometry, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import type { HalfCubeDocument, SketchFeature, SketchProjection } from "../../../app/src/document/types.ts";
import type { EngineLink } from "../../../app/src/model/engine-link.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { EMPTY_PROJECTED, originSketchFrame } from "../../../app/src/model/sketch-frames.ts";
import { faceDisc, faceSketchDocument, topFaceFrame, topFaceProjected } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult, undoDepth } from "../commands/helpers.ts";

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** What the projections give in the stand-in: an edge named "nothing" gives nothing (it misses the plane). */
function projectedOf(projections: readonly SketchProjection[]): ProjectedGeometry {
  const out: ProjectedGeometry = { points: [], lines: [], circles: [], arcs: [] };
  projections.forEach((entry, e) =>
    entry.sources.forEach((source, j) => {
      const tag = { projection: e, source: j };
      if (source.kind === "bodyEdge" && source.edge.edge !== "nothing") {
        const base = `${source.edge.body}/${source.edge.edge}`;
        const y = -10 - 5 * out.lines.length;
        out.points.push({ id: `@vertex:${base}:start`, x: 0, y, ...tag }, { id: `@vertex:${base}:end`, x: 60, y, ...tag });
        out.lines.push({ id: `@edge:${base}`, p1: `@vertex:${base}:start`, p2: `@vertex:${base}:end`, ...tag });
      }
      if (source.kind === "body") out.points.push({ id: `@vertex:${source.body}/@sec:f2:start:m2`, x: 30, y: 0, ...tag });
    }),
  );
  return out;
}

function stepExtra(f: { id: string; type: string }): Partial<StepStatus> | null {
  if (f.type !== "sketch") return null;
  const s = f as unknown as SketchFeature;
  const onFace = s.plane.kind === "bodyFace";
  const own = onFace ? topFaceProjected : EMPTY_PROJECTED;
  const extra = projectedOf(s.projections ?? []);
  return {
    frame: onFace ? topFaceFrame : originSketchFrame(s.plane.kind === "originPlane" ? s.plane.plane : "xy"),
    projected: { points: [...own.points, ...extra.points], lines: [...own.lines, ...extra.lines], circles: [...own.circles, ...extra.circles], arcs: [] },
  };
}

function harness(doc: HalfCubeDocument = faceSketchDocument(faceDisc())) {
  // An edge named "toomany" makes the sketch step fail as the engine does with too much projected geometry.
  const stepProblem = (f: { id: string; type: string }) =>
    f.type === "sketch" && (f as unknown as SketchFeature).projections?.some((p) => p.sources.some((x) => x.kind === "bodyEdge" && x.edge.edge === "toomany"))
      ? { code: "projected_too_many" as const, message: "Sketch: too many (test).", values: { count: 2001, allowed: 2000 } }
      : null;
  const engine = fakeEngine({ stepExtra, stepProblem });
  const sent: CommandInput[] = [];
  const link: EngineLink = {
    ...engine.link,
    request: ((command: CommandInput, options?: unknown) => {
      sent.push(command);
      return (engine.link.request as (c: CommandInput, o?: unknown) => unknown)(command, options);
    }) as EngineLink["request"],
  };
  const model = new HalfCubeModelImpl(link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const lastSolve = () => sent.filter((c): c is Extract<CommandInput, { type: "sketch.solve" }> => c.type === "sketch.solve").at(-1)!;
  const sketch = (id: string) => model.document.getSnapshot().timeline.find((f) => f.id === id) as SketchFeature;
  return { model, commands: model.commands, store: model.document, sent, lastSolve, sketch };
}

async function settled(model: HalfCubeModelImpl, id: string): Promise<void> {
  for (let i = 0; i < 50; i++) {
    await flush();
    if (model.sketchPlane(id)?.state === "resolved") return;
  }
  throw new Error("The shown model did not settle.");
}

const errorOf = (answer: { ok: boolean; error?: { code: string; details?: Record<string, unknown> } }) => (answer.ok ? null : answer.error!);

describe("projecting into a sketch on a body face through the commands", () => {
  it("adds an edge as ONE undo step, sends what it gives with every solve, and refuses what cannot be projected", async () => {
    const h = harness();
    await settled(h.model, "f5");
    okResult(await h.commands.run("sketch.edit", { sketch: "f5" }));
    const depth = undoDepth(h.store);

    const added = okResult<{ projections: SketchProjection[] }>(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "f2:start:l1" }] }));
    expect(added.projections).toEqual([{ mode: "project", sources: [{ kind: "bodyEdge", edge: { body: "b1", edge: "f2:start:l1" } }], linked: true }]);
    expect(undoDepth(h.store)).toBe(depth + 1);
    // The face's frame stays, the projected geometry now has the edge, tagged with where it came from.
    expect(h.lastSolve().frame).toEqual(topFaceFrame);
    expect(h.lastSolve().projected?.lines.map((l) => l.id)).toEqual([...topFaceProjected.lines.map((l) => l.id), "@edge:b1/f2:start:l1"]);
    expect(h.lastSolve().projected?.lines.at(-1)).toMatchObject({ projection: 0, source: 0 });

    // The same edge again changes nothing (no undo step).
    okResult(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "f2:start:l1" }] }));
    expect(undoDepth(h.store)).toBe(depth + 1);

    // An edge that gives nothing, a body made after the sketch, edge and face at once: refused, nothing changes.
    expect(errorOf(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "nothing" }] }))).toMatchObject({ code: "invalid", details: { invalidCode: "projectNothing" } });
    expect(errorOf(await h.commands.run("sketch.intersect", { sources: [{ body: "b9" }] }))).toMatchObject({ code: "invalid", details: { invalidCode: "projectLate" } });
    expect(errorOf(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "a", face: "b" }] }))).toMatchObject({ code: "invalid_params" });
    // A sketch the engine refuses with the new projection (too much projected geometry): refused with the engine's problem.
    expect(errorOf(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "toomany" }] }))).toMatchObject({ code: "refused", details: { problem: { code: "projected_too_many" } } });
    expect(undoDepth(h.store)).toBe(depth + 1);
    expect(h.sketch("f5").projections).toHaveLength(1);
    await h.commands.run("sketch.finish", {});
  });

  it("unlinks a projected edge into own fixed geometry as ONE undo step; the face's own edges cannot be unlinked", async () => {
    const h = harness();
    await settled(h.model, "f5");
    okResult(await h.commands.run("sketch.edit", { sketch: "f5" }));
    okResult(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "f2:start:l1" }] }));
    // An own point tied to the projected end: after unlinking it is tied to the copy.
    const tie = okResult<{ added: { points: string[]; constraints: string[] } }>(await h.commands.run("sketch.point.add", { at: { snap: "@vertex:b1/f2:start:l1:end" } }));
    const depth = undoDepth(h.store);

    expect(errorOf(await h.commands.run("sketch.projection.unlink", { id: "@edge:f2:end:l1" }))).toMatchObject({ code: "invalid", details: { invalidCode: "unlinkNotLinked" } });
    const out = okResult<{ curves: string[]; projections: SketchProjection[] }>(await h.commands.run("sketch.projection.unlink", { id: "@edge:b1/f2:start:l1" }));
    expect(out.curves).toHaveLength(1);
    expect(out.projections).toEqual([]);
    expect(undoDepth(h.store)).toBe(depth + 1);
    const f = h.sketch("f5");
    expect("projections" in f).toBe(false);
    const copy = f.sketch.lines.find((l) => l.id === out.curves[0])!;
    expect(f.sketch.points.find((p) => p.id === copy.p1)).toMatchObject({ x: 0, y: -10 });
    expect(f.sketch.points.find((p) => p.id === copy.p2)).toMatchObject({ x: 60, y: -10 });
    expect(f.sketch.constraints).toContainEqual(expect.objectContaining({ kind: "fix", refs: [copy.id] }));
    // The coincident constraint of the own point names the copy's end now.
    const coincident = f.sketch.constraints.find((c) => c.id === tie.added.constraints[0])!;
    expect(coincident.refs).toEqual([tie.added.points[0], copy.p2]);
    // The step of the copy is recorded like a copy of the modify tools.
    expect(f.sketch.steps?.at(-1)).toMatchObject({ kind: "copy" });
    // Solved without the projection from now on.
    expect(h.lastSolve().projected?.lines.map((l) => l.id)).toEqual(topFaceProjected.lines.map((l) => l.id));

    // Undo brings the projection back, and the open sketch is solved with what it gives again.
    expect(h.store.undo()).toBe(true);
    for (let i = 0; i < 20; i++) await flush();
    expect(h.sketch("f5").projections).toHaveLength(1);
    expect(h.lastSolve().projected?.lines.map((l) => l.id)).toContain("@edge:b1/f2:start:l1");
    await h.commands.run("sketch.finish", {});
  });
});

describe("removing a projection through the command", () => {
  it("removes the source of a projected element with the constraints on it as ONE undo step; the face's own edges stay", async () => {
    const h = harness();
    await settled(h.model, "f5");
    okResult(await h.commands.run("sketch.edit", { sketch: "f5" }));
    okResult(await h.commands.run("sketch.project", { sources: [{ body: "b1", edge: "f2:start:l1" }, { body: "b1", edge: "f2:start:l3" }] }));
    // An own point tied to the projected end of l1: the tie goes with the projection.
    const tie = okResult<{ added: { points: string[]; constraints: string[] } }>(await h.commands.run("sketch.point.add", { at: { snap: "@vertex:b1/f2:start:l1:end" } }));
    const depth = undoDepth(h.store);

    expect(errorOf(await h.commands.run("sketch.projection.remove", { id: "@edge:f2:end:l1" }))).toMatchObject({ code: "invalid", details: { invalidCode: "removeNotProjected" } });
    expect(undoDepth(h.store)).toBe(depth);
    const out = okResult<{ removedConstraints: string[]; projections: SketchProjection[] }>(await h.commands.run("sketch.projection.remove", { id: "@vertex:b1/f2:start:l1:end" }));
    expect(out.removedConstraints).toEqual(tie.added.constraints);
    expect(out.projections).toEqual([{ mode: "project", sources: [{ kind: "bodyEdge", edge: { body: "b1", edge: "f2:start:l3" } }], linked: true }]);
    expect(undoDepth(h.store)).toBe(depth + 1);
    const f = h.sketch("f5");
    // The own point stays, free now; no copy of the line was made.
    expect(f.sketch.points.map((p) => p.id)).toContain(tie.added.points[0]);
    expect(f.sketch.lines).toHaveLength(0);
    expect(f.sketch.constraints.map((c) => c.id)).not.toContain(tie.added.constraints[0]);
    // Solved with the face's edges and the edge that stays projected.
    expect(h.lastSolve().projected?.lines.map((l) => l.id)).toEqual([...topFaceProjected.lines.map((l) => l.id), "@edge:b1/f2:start:l3"]);

    // Removing the last source leaves the field out; undo brings it back.
    okResult(await h.commands.run("sketch.projection.remove", { id: "@edge:b1/f2:start:l3" }));
    expect("projections" in h.sketch("f5")).toBe(false);
    expect(h.store.undo()).toBe(true);
    for (let i = 0; i < 20; i++) await flush();
    expect(h.sketch("f5").projections).toHaveLength(1);
    await h.commands.run("sketch.finish", {});
  });
});

describe("projecting into a sketch on an origin plane", () => {
  it("sends the projected geometry of its projections with every solve, never a frame", async () => {
    const h = harness();
    await settled(h.model, "f5");
    const { sketch } = okResult<{ sketch: string }>(await h.commands.run("sketch.create", { plane: "xz" }));
    expect(h.lastSolve().projected).toBeUndefined();
    const out = okResult<{ projections: SketchProjection[] }>(await h.commands.run("sketch.intersect", { sources: [{ body: "b1" }] }));
    expect(out.projections).toEqual([{ mode: "intersect", sources: [{ kind: "body", body: "b1" }], linked: true }]);
    expect(h.lastSolve().frame).toBeUndefined();
    expect(h.lastSolve().projected?.points.map((p) => p.id)).toEqual(["@vertex:b1/@sec:f2:start:m2"]);
    await h.commands.run("sketch.finish", {});
    // Opened again, it is opened on the rebuild's projected geometry.
    await settled(h.model, sketch);
    expect(h.model.sketchPlane(sketch)).toMatchObject({ state: "resolved", projected: { points: [{ id: "@vertex:b1/@sec:f2:start:m2" }] } });
    okResult(await h.commands.run("sketch.edit", { sketch }));
    expect(h.lastSolve().projected?.points.map((p) => p.id)).toEqual(["@vertex:b1/@sec:f2:start:m2"]);
    await h.commands.run("sketch.finish", {});
  });

  it("lists the four commands", () => {
    const ids = harness().commands.list().map((c) => c.id);
    expect(ids).toEqual(expect.arrayContaining(["sketch.project", "sketch.intersect", "sketch.projection.unlink", "sketch.projection.remove"]));
  });
});
