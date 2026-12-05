// A step that ends the real engine at every rebuild, through the whole chain of the application: the file flow puts the opened
// document into the window, ModelSync sends it, the testing engine ends in step f4 (HALFCUBE_TEST_CRASH_STEP) and writes its crash note, the
// session restarts it, and the same document goes out again with f4 listed. The document is open, f4 is a failed step with step_crashed, the
// other body is there, and nothing was locked. The same engine ends at every rebuild of f4, so a changed f4 crashes it once more and is listed again.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { EngineProblem } from "../../../app/src/engine/status.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { crashWords } from "../../../app/src/ui/loading/engine.ts";
import { bodyNameOf, stepNameOf } from "../../../app/src/steps/common/geom-words.ts";
import { linkSession, type EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "../engine/helpers/builds.ts";
import { opened, rig } from "../files/flow-helpers.ts";
import { twoBodies } from "./crash-fixture.ts";

let before: string | undefined;
beforeAll(() => {
  before = process.env.HALFCUBE_TEST_CRASH_STEP;
  process.env.HALFCUBE_TEST_CRASH_STEP = "f4";
});
afterAll(() => {
  if (before === undefined) delete process.env.HALFCUBE_TEST_CRASH_STEP;
  else process.env.HALFCUBE_TEST_CRASH_STEP = before;
});

const editStep = (id: string, patch: Record<string, unknown>) => (d: HalfCubeDocument): HalfCubeDocument => ({
  ...d,
  timeline: d.timeline.map((f) => (f.id === id ? { ...f, ...patch } : f)),
});

/** A window with the real engine: the file flow of the tests, ModelSync on its store, the session that restarts the engine. */
async function window() {
  const session = new EngineSession({
    createTransport: () => new NativeTransport({ exe: nativeTestingExe }),
    startupSelftests: false,
    restartDelayMs: 10,
  });
  await session.start();
  const guard: { sync: ModelSync | null } = { sync: null };
  const r = rig({ modelGuard: { refusalFor: (d: HalfCubeDocument) => guard.sync?.refusalFor(d) ?? null } });
  // What every model.sync of the window looked like: the list of crashed steps it carried.
  const sent: { purpose: string; crashedSteps: string[] | undefined }[] = [];
  const real = linkSession(session);
  const link: EngineLink = {
    ...real,
    request: ((command: CommandInput, options?: Parameters<EngineLink["request"]>[1]) => {
      if (command.type === "model.sync") sent.push({ purpose: command.purpose, crashedSteps: command.crashedSteps });
      return real.request(command, options);
    }),
  };
  const sync = new ModelSync(link, r.store);
  guard.sync = sync;
  // As host.ts does: a just opened document whose computation did not finish is the flow's business.
  sync.onEngineEvent((event) => void r.flow.modelTrouble(event));
  // The problems the session showed while it restarted the engine.
  const problems: EngineProblem[] = [];
  session.subscribe((s) => {
    if (s.problem && s.phase === "restarting" && !problems.includes(s.problem)) problems.push(s.problem);
  });
  const stepState = (id: string) => sync.getView().steps.find((s) => s.featureId === id);
  const ready = () => vi.waitFor(() => expect(session.getStatus().phase).toBe("ready"), { timeout: 20_000 });
  return { session, r, sync, sent, problems, stepState, ready, stop: async () => { sync.dispose(); await session.stop(); } };
}

describeUnless(skipUnlessNativeTesting, "a step that ends the real engine at every rebuild", () => {
  it("opens the file: f4 is a failed step with step_crashed, the other body is there, nothing is locked; changing f4 builds it again", async () => {
    const w = await window();
    const { r, sync, session } = w;
    // The empty document of the new window is computed first.
    await vi.waitFor(() => expect(sync.getView().revision).toBeGreaterThan(0), { timeout: 20_000 });
    expect(session.getStatus().restarts).toBe(0);

    r.bridge.openResults.push(opened("tok-2", "Treppe.hcube"));
    r.engine.unpacks.push({ doc: twoBodies() });
    expect(await r.flow.open()).toBe("done");

    // Crash, restart, the same document again with f4 left out.
    await vi.waitFor(() => expect(w.stepState("f4")?.state).toBe("error"), { timeout: 30_000 });
    await w.ready();
    expect(w.stepState("f4")?.problem).toMatchObject({ code: "step_crashed", refs: ["f4"] });
    expect(sync.getView().steps.map((s) => [s.featureId, s.state])).toEqual([
      ["f1", "ok"],
      ["f2", "ok"],
      ["f3", "ok"],
      ["f4", "error"],
    ]);
    expect(sync.getView().bodies.map((b) => b.id)).toEqual(["b1"]);
    expect(sync.getView().error).toBeUndefined();
    expect(session.getStatus().restarts).toBe(1);
    // The document is open, not closed again, and no lock message was shown.
    expect(r.flow.getState().token).toBe("tok-2");
    expect(r.store.getSnapshot().timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4"]);
    expect(r.asker.problems()).toEqual([]);
    expect(session.client.hangGuard.empty).toBe(true);
    // The window of the restart named the step by the name it has in the document, never by its id.
    expect(w.problems).toHaveLength(1);
    expect(w.problems[0]).toMatchObject({ code: "engine_crashed", crashedStep: { id: "f4", body: null } });
    const { t } = makeState("de");
    const doc = r.store.getSnapshot();
    const words = crashWords(w.problems[0]!, t, { step: (id) => stepNameOf(t, doc, id), body: (id) => bodyNameOf(t, doc, id) });
    expect(words?.subtitle).toBe("Die Engine ist beim Berechnen des Schritts „Extrusion2“ abgestürzt.");
    expect(words?.note).toContain("„Extrusion2“");
    // What went out: the empty document, the opened one (no list, nothing had crashed yet), the opened one again with f4 listed.
    expect(w.sent.map((s) => s.crashedSteps)).toEqual([undefined, undefined, ["f4"]]);

    // The user changes f4: it leaves the list and is built again; the testing engine ends on it again, and it is listed again.
    r.store.commit(editStep("f4", { distance: mmQ(7) }));
    await vi.waitFor(() => expect(session.getStatus().restarts).toBe(2), { timeout: 30_000 });
    await vi.waitFor(() => expect(w.stepState("f4")?.problem?.code).toBe("step_crashed"), { timeout: 30_000 });
    await w.ready();
    expect(w.sent.slice(3).map((s) => s.crashedSteps)).toEqual([undefined, ["f4"]]);
    expect(sync.getView().bodies.map((b) => b.id)).toEqual(["b1"]);

    // Suppressing it takes it off the list for good: it is not built, so nothing ends the engine.
    r.store.commit(editStep("f4", { suppressed: true }));
    await vi.waitFor(() => expect(w.stepState("f4")?.state).toBe("suppressed"), { timeout: 30_000 });
    expect(session.getStatus().restarts).toBe(2);
    expect(w.sent.at(-1)!.crashedSteps).toBeUndefined();
    expect(sync.getView().bodies.map((b) => b.id)).toEqual(["b1"]);
    expect(r.asker.problems()).toEqual([]);
    await w.stop();
  }, 120_000);

  it("a crash of a change in the open document: the same, and the step is named in the restart window", async () => {
    const w = await window();
    const { r, sync, session } = w;
    r.store.load(twoBodies());
    await vi.waitFor(() => expect(w.stepState("f4")?.problem?.code).toBe("step_crashed"), { timeout: 30_000 });
    await w.ready();
    // The user adds a change after it: the list holds f4 (unchanged), the rebuild needs no further restart.
    r.store.commit(editStep("f2", { distance: mmQ(14) }));
    await vi.waitFor(() => expect(sync.getView().revision).toBeGreaterThanOrEqual(3), { timeout: 30_000 });
    expect(w.sent.at(-1)!.crashedSteps).toEqual(["f4"]);
    expect(session.getStatus().restarts).toBe(1);
    expect(w.stepState("f2")?.state).toBe("ok");
    expect(w.stepState("f4")?.problem?.code).toBe("step_crashed");
    await w.stop();
  }, 120_000);
});
