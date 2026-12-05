// The chamfer dialog command over the real engine (release build): edges are chosen by clicks on what the view shows, the preview is the engine's answer
// for exactly these values, a click on the chamfer face takes its edge out again, OK commits one step whose result is the previewed body, editing asks the
// engine for the body as it was before the step (so its edges can be picked again), and a distance that is too large is said by the dialog and not
// committed. The rules of the kind are in tests/unit/steps/chamfer.test.ts (stand-in engine) and engine/tests/unit/features/chamfer_test.cpp.
// Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { ChamferFeature } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { ChamferCommand } from "../../../app/src/steps/chamfer/command.ts";
import { hostOf } from "../../../app/src/steps/chamfer/start.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { testLink, until } from "./helpers/model-contract.ts";

const SLOW = 30_000;

describeUnless(skipUnlessNativeRelease, "the chamfer dialog against the real engine", () => {
  let engine: TestEngine;
  // One engine per test: a model counts its revisions from 1, and the engine refuses a revision that is not higher than the last it accepted.
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  function setupModel() {
    const m = new HalfCubeModelImpl(testLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-chamfer-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.commit(KIND_SAMPLES.box());
    const command = new ChamferCommand(hostOf(m, { step: (n) => `Fase${n}` }), { decimalComma: false, settings: () => m.document.getSnapshot().settings });
    return { m, command };
  }
  type Setup = ReturnType<typeof setupModel>;
  const shown = (s: Setup) => until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.outcome !== null && !v.pending, "the shown model", SLOW);
  /** The preview of the dialog's values has come: the shown model is a preview answer and nothing is pending. */
  const previewed = (s: Setup, ok: (v: ReturnType<Setup["m"]["getModelView"]>) => boolean = () => true) =>
    until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "preview" && !v.pending && ok(v), "the preview", SLOW);
  const edgeOf = (v: ReturnType<Setup["m"]["getModelView"]>, name: string) => ({ kind: "edge" as const, bodyId: "b1", edgeId: v.bodies.find((b) => b.id === "b1")!.edges.findIndex((e) => e.name === name) });
  const chamferFaceOf = (v: ReturnType<Setup["m"]["getModelView"]>, edge: string) => ({
    kind: "face" as const,
    bodyId: "b1",
    faceId: v.bodies.find((b) => b.id === "b1")!.faces.findIndex((f) => f.name.endsWith(`:chamfer:${edge}`)),
  });
  const chamfers = (s: Setup) => s.m.document.getSnapshot().timeline.filter((f): f is ChamferFeature => f.type === "chamfer");
  const volume = (v: ReturnType<Setup["m"]["getModelView"]>) => v.bodies.find((b) => b.id === "b1")!.volume;

  it("chooses an edge by a click, previews it, takes it out by a click on its chamfer face, and commits the previewed body", async () => {
    const s = setupModel();
    const before = await shown(s);
    const v0 = volume(before);
    s.command.begin({ base: before.bodies.filter((b) => !b.preview) });
    expect(s.command.getState()).toMatchObject({ phase: "dialog", baseReady: true, invalid: { kind: "noEdges" } });

    expect(s.command.pickEdge(edgeOf(before, "f2:lateral:p1"), before.bodies)).toBe("added");
    const withChamfer = await previewed(s, (v) => v.bodies.some((b) => b.faces.some((f) => f.name.endsWith(":chamfer:f2:lateral:p1"))));
    // 10 mm on both faces of a 10 mm edge: a triangle of 10 x 10 mm (50 mm²) along it.
    expect(volume(withChamfer)).toBeCloseTo(v0 - 500, 6);
    expect(s.command.getState().failure).toBeNull();

    // A click on the chamfer face takes its edge out again: nothing to preview, the committed model is back.
    expect(s.command.pickEdge(chamferFaceOf(withChamfer, "f2:lateral:p1"), withChamfer.bodies)).toBe("removed");
    expect(s.command.getState().invalid).toEqual({ kind: "noEdges" });
    const back = await until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "commit" && !v.pending && volume(v) === v0, "the committed model", SLOW);
    expect(volume(back)).toBe(v0);

    expect(s.command.pickEdge(edgeOf(back, "f2:lateral:p1"), back.bodies)).toBe("added");
    s.command.setText(0, "distance", "3");
    const three = await previewed(s, (v) => Math.abs(volume(v) - (v0 - 4.5 * 10)) < 1e-6);
    expect(volume(three)).toBeCloseTo(v0 - 45, 6);
    await s.command.confirm();
    expect(s.command.getState().phase).toBe("idle");
    expect(chamfers(s)).toMatchObject([{ name: "Fase1", sets: [{ edges: [{ body: "b1", edge: "f2:lateral:p1" }], kind: "equal", distance: { value: 3, unit: "mm" } }] }]);
    const committed = await until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "commit" && !v.pending && Math.abs(volume(v) - (v0 - 45)) < 1e-6, "the committed chamfer", SLOW);
    expect(committed.steps.every((st) => st.state === "ok")).toBe(true);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("opens an existing step on the body as it was before it, so the chamfered edge can be picked again and another one added", async () => {
    const s = setupModel();
    const before = await shown(s);
    const v0 = volume(before);
    s.command.begin({ edges: [{ body: "b1", edge: "f2:lateral:p1" }], base: before.bodies.filter((b) => !b.preview) });
    s.command.setText(0, "distance", "2");
    await previewed(s, (v) => Math.abs(volume(v) - (v0 - 20)) < 1e-6);
    await s.command.confirm();
    const id = chamfers(s)[0]!.id;
    await until(s.m.subscribeModel, () => s.m.getModelView(), (v) => v.purpose === "commit" && !v.pending && Math.abs(volume(v) - (v0 - 20)) < 1e-6, "the committed chamfer", SLOW);

    s.command.edit(id);
    expect(s.command.getState()).toMatchObject({ mode: "edit", featureId: id, sets: [{ edges: [{ body: "b1", edge: "f2:lateral:p1" }] }] });
    await until(s.command.subscribe, s.command.getState, (st) => st.baseReady, "the body before the step", SLOW);
    const world = s.command.pickWorld()!;
    // The edge the step chamfers is an edge of the body before it, with its name.
    expect(world.base.find((b) => b.id === "b1")!.edges.map((e) => e.name)).toContain("f2:lateral:p1");

    // Another edge: clicked in the model as the preview shows it (the chamfered one is a chamfer face there), added to the first set.
    const shownNow = await previewed(s, (v) => v.bodies.some((b) => b.faces.some((f) => f.name === `${id}:chamfer:f2:lateral:p1`)));
    expect(s.command.pickEdge(edgeOf(shownNow, "f2:end:l1"), shownNow.bodies)).toBe("added");
    expect(s.command.getState().sets[0]?.edges).toEqual([
      { body: "b1", edge: "f2:lateral:p1" },
      { body: "b1", edge: "f2:end:l1" },
    ]);
    await previewed(s, (v) => volume(v) < v0 - 20 - 1);
    await s.command.confirm();
    expect(chamfers(s)).toHaveLength(1);
    expect(chamfers(s)[0]?.sets[0]?.edges).toHaveLength(2);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("says a distance that is too large in the dialog, keeps the values, and commits nothing", async () => {
    const s = setupModel();
    const before = await shown(s);
    s.command.begin({ edges: [{ body: "b1", edge: "f2:end:l1" }], base: before.bodies.filter((b) => !b.preview) });
    s.command.setText(0, "distance", "45");
    const failed = await until(s.command.subscribe, s.command.getState, (st) => st.failure?.kind === "preview", "the refused preview", SLOW);
    expect(failed.failure).toMatchObject({ kind: "preview", problem: { code: "chamfer_failed", values: { set: 1 } } });
    await s.command.confirm();
    expect(s.command.getState().phase).toBe("dialog");
    expect(s.command.getState().failure).toMatchObject({ kind: "rejected", problem: { code: "chamfer_failed" } });
    expect(chamfers(s)).toHaveLength(0);
    // Back to a distance that fits: the preview works again and OK commits.
    s.command.setText(0, "distance", "2");
    await until(s.command.subscribe, s.command.getState, (st) => st.failure === null && !st.pending, "the preview again", SLOW);
    await s.command.confirm();
    expect(chamfers(s)).toHaveLength(1);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);
});
