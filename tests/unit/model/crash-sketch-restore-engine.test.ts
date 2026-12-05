// A sketch that ends the real engine at every rebuild, in a document that comes back from the session after a reload (screens/main/autosave.ts,
// as screens/main/main-model.ts creates the model): ModelSync starts on the restored document while the engine session starts, the testing
// engine ends in sketch f3 (HALFCUBE_TEST_CRASH_STEP), the session restarts it, and the same document goes out again with f3 listed. f3 fails
// with step_crashed, the extrusion f4 of its circle fails with upstream_failed, the box b1 is there and the rebuild is no error of the whole
// command. "Recompute all" empties the list, the engine ends on f3 once more, and f3 is listed again.
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import type { EngineProblem } from "../../../app/src/engine/status.ts";
import { EngineSession } from "../../../app/src/engine/session.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import { linkSession, type EngineLink } from "../../../app/src/model/engine-link.ts";
import { ModelSync } from "../../../app/src/model/model-sync.ts";
import { loadSessionDocument, saveSessionDocument, type SessionStorageLike } from "../../../app/src/screens/main/autosave.ts";
import { NativeTransport } from "../../../desktop/src/native-transport.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "../engine/helpers/builds.ts";
import { twoBodies } from "./crash-fixture.ts";

let before: string | undefined;
beforeAll(() => {
  before = process.env.HALFCUBE_TEST_CRASH_STEP;
  process.env.HALFCUBE_TEST_CRASH_STEP = "f3";
});
afterAll(() => {
  if (before === undefined) delete process.env.HALFCUBE_TEST_CRASH_STEP;
  else process.env.HALFCUBE_TEST_CRASH_STEP = before;
});

/** The tab's session storage, in memory. */
function memoryStorage(): SessionStorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

describeUnless(skipUnlessNativeTesting, "a sketch that ends the real engine, in a document restored from the session", () => {
  it("opens with f3 failed (step_crashed), f4 upstream_failed and b1 built; “Recompute all” tries f3 again and lists it again", async () => {
    // The page before the reload stored the document; the page after it reads it back.
    const storage = memoryStorage();
    saveSessionDocument(twoBodies(), storage);
    const restored = loadSessionDocument(storage);
    expect(restored?.timeline.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4"]);
    const store = new DocumentStore(restored!);

    const session = new EngineSession({
      createTransport: () => new NativeTransport({ exe: nativeTestingExe }),
      startupSelftests: false,
      restartDelayMs: 10,
    });
    const sent: (string[] | undefined)[] = [];
    const real = linkSession(session);
    const link: EngineLink = {
      ...real,
      request: ((command: CommandInput, options?: Parameters<EngineLink["request"]>[1]) => {
        if (command.type === "model.sync") sent.push(command.crashedSteps);
        return real.request(command, options);
      }),
    };
    // As on the page: the model exists before the engine is ready and sends the restored document as soon as it is.
    const sync = new ModelSync(link, store);
    const problems: EngineProblem[] = [];
    session.subscribe((s) => {
      if (s.problem && s.phase === "restarting" && !problems.includes(s.problem)) problems.push(s.problem);
    });
    const stepState = (id: string) => sync.getView().steps.find((s) => s.featureId === id);
    const ready = () => vi.waitFor(() => expect(session.getStatus().phase).toBe("ready"), { timeout: 20_000 });
    try {
      await session.start();

      await vi.waitFor(() => expect(stepState("f3")?.problem?.code).toBe("step_crashed"), { timeout: 30_000 });
      await ready();
      expect(sync.getView().error).toBeUndefined();
      expect(stepState("f3")?.problem).toMatchObject({ code: "step_crashed", refs: ["f3"] });
      expect(stepState("f4")?.problem).toMatchObject({ code: "upstream_failed", refs: ["f3"] });
      expect(sync.getView().steps.map((s) => [s.featureId, s.state])).toEqual([
        ["f1", "ok"],
        ["f2", "ok"],
        ["f3", "error"],
        ["f4", "error"],
      ]);
      expect(sync.getView().bodies.map((b) => b.id)).toEqual(["b1"]);
      expect(session.getStatus().restarts).toBe(1);
      expect(session.client.hangGuard.empty).toBe(true);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatchObject({ code: "engine_crashed", crashedStep: { id: "f3" } });
      // The restored document as it was (nothing listed), then the same with f3 listed.
      expect(sent).toEqual([undefined, ["f3"]]);
      // The document stays as it was restored.
      expect(store.getSnapshot()).toBe(restored);

      // "Recompute all": the list is emptied, the engine ends on f3 again, and the same state goes out with f3 listed again.
      void sync.recomputeAll();
      await vi.waitFor(() => expect(session.getStatus().restarts).toBe(2), { timeout: 30_000 });
      await ready();
      await vi.waitFor(() => expect(sent).toHaveLength(4), { timeout: 30_000 });
      await vi.waitFor(() => expect(sync.getView().pending).toBe(false), { timeout: 30_000 });
      expect(sent.slice(2)).toEqual([undefined, ["f3"]]);
      expect(stepState("f3")?.problem?.code).toBe("step_crashed");
      expect(stepState("f4")?.problem?.code).toBe("upstream_failed");
      expect(sync.getView().bodies.map((b) => b.id)).toEqual(["b1"]);
      expect(sync.getView().error).toBeUndefined();
      expect(session.client.hangGuard.empty).toBe(true);
    } finally {
      sync.dispose();
      await session.stop();
    }
  }, 120_000);
});
