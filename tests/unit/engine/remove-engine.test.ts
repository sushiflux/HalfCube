// The remove step and "Alle berechnen" as the app uses them, against the real engine (release build): the commands remove.create and
// model.recomputeAll go through the model layer to the native engine process; the bodies end with the step, the steps that made them stay, the
// answer lists the ended bodies, and a recompute builds every step again where a plain sync takes them from the engine's cache. The rules of the
// kind itself are in engine/tests/unit/features/remove_test.cpp. Skipped, with the reason in the name, when the engine build is missing.
import { afterEach, beforeEach, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";
import { testLink, until } from "./helpers/model-contract.ts";

const SLOW = 30_000;

describeUnless(skipUnlessNativeRelease, "the remove step and Alle berechnen against the real engine", () => {
  let engine: TestEngine;
  // One engine per test: a model counts its revisions from 1, and the engine refuses a revision that is not higher than the last it accepted (engine/src/core/engine.cpp).
  beforeEach(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterEach(async () => {
    await engine.client.stop();
  });

  /** A model over the real engine with the box and the second box of the samples (b1, b2): two bodies made by two steps. */
  function model(doc: HalfCubeDocument = KIND_SAMPLES.box()) {
    const m = new HalfCubeModelImpl(testLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-remove-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    m.document.commit(doc);
    return m;
  }
  const shown = (m: ReturnType<typeof model>) => until(m.subscribeModel, () => m.getModelView(), (v) => v.outcome !== null && !v.pending, "the shown model", SLOW);

  it("takes the bodies out of the result: the engine lists them as ended, the steps that made them stay", async () => {
    const m = model();
    const before = await shown(m);
    expect(before.bodies.map((b) => b.id).sort()).toEqual(["b1", "b2"]);
    expect(before.endedBodies).toEqual([]);

    const answer = await m.commands.run("remove.create", { bodies: ["b1"] });
    expect(answer.ok).toBe(true);
    const after = await until(m.subscribeModel, () => m.getModelView(), (v) => v.bodies.length === 1, "the removed body to leave the view", SLOW);
    expect(after.bodies.map((b) => b.id)).toEqual(["b2"]);
    expect(after.endedBodies).toEqual([{ body: "b1", step: (answer as { ok: true; result: { feature: string } }).result.feature }]);
    // The steps that made the body are still built.
    expect(after.steps.filter((s) => s.state === "ok").length).toBe(m.document.getSnapshot().timeline.length);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("gives the body back unchanged when the step is undone", async () => {
    const m = model();
    const before = await shown(m);
    const key = before.bodies.find((b) => b.id === "b1")!.meshKey;
    expect((await m.commands.run("remove.create", { bodies: ["b1"] })).ok).toBe(true);
    await until(m.subscribeModel, () => m.getModelView(), (v) => v.bodies.length === 1, "the body to go", SLOW);
    m.document.undo();
    const back = await until(m.subscribeModel, () => m.getModelView(), (v) => v.bodies.length === 2 && v.endedBodies.length === 0, "the body to come back", SLOW);
    expect(back.bodies.find((b) => b.id === "b1")!.meshKey).toBe(key);
  }, SLOW);

  it("recomputes every step without the engine's cache, where a plain sync takes them from it", async () => {
    const m = model();
    await shown(m);
    // A second sync of the same state: every step comes from the engine's cache.
    const again = await m.sync.refresh();
    expect(again.kind).toBe("done");
    if (again.kind !== "done") return;
    expect(again.value.message.steps.every((s) => s.cached)).toBe(true);

    const answer = await m.commands.run("model.recomputeAll", {});
    expect(answer).toMatchObject({ ok: true, result: { failed: 0, outcome: "ok" } });
    // The method under the command: every step of its answer was built, none taken from the cache.
    const fresh = await m.sync.recomputeAll();
    expect(fresh.kind).toBe("done");
    if (fresh.kind !== "done") return;
    expect(fresh.value.message.steps.length).toBeGreaterThan(0);
    expect(fresh.value.message.steps.some((s) => s.cached)).toBe(false);
    expect(engine.schemaErrors).toEqual([]);
  }, SLOW);

  it("says body_ended with the body and the step that took it when a second remove names it again", async () => {
    const doc = KIND_SAMPLES.remove();
    const [remove] = doc.timeline.filter((f): f is Feature & { type: "remove" } => f.type === "remove");
    expect(remove).toBeDefined();
    const second: Feature = { ...remove!, id: "f11", name: "Entfernen2" };
    const reply = await engine.client.request({ type: "model.sync", revision: 900, document: { ...doc, timeline: [...doc.timeline, second] } as never, purpose: "commit", noCache: true }).reply;
    expect(reply.message.type).toBe("modelResult");
    expect(reply.message.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "error", problem: { code: "body_ended", refs: ["b1", remove!.id] } });
    expect(engine.schemaErrors).toEqual([]);
  });
});
