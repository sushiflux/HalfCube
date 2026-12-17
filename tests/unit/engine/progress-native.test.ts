// Slow work against work that hangs, with the real native engine. The testing build waits before each step it builds when the environment
// variable HALFCUBE_TEST_SLOW_STEPS asks for it ("400": every step, "f2=60000": only that one), without ever looking at a cancel, as one long
// kernel operation does. A rebuild that takes much longer than the limit goes through because the engine reports each step; a step that
// never ends is still found, and the same document is refused after the second time.
import { afterEach, describe, expect, it } from "vitest";
import type { CommandInput, EngineProgress } from "../../../app/src/engine/client.ts";
import { EngineCrashedError, EngineRefusedError } from "../../../app/src/engine/errors.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const native = { kind: "native" as const, path: nativeTestingExe };
const VARIABLE = "HALFCUBE_TEST_SLOW_STEPS";
const before = process.env[VARIABLE];
afterEach(() => {
  if (before === undefined) delete process.env[VARIABLE];
  else process.env[VARIABLE] = before;
});

/** The sketch and box of the fixtures with construction planes behind them: `steps` quick steps in all. */
function manySteps(steps: number): HalfCubeDocument {
  const doc = document(rectangle(3));
  const planes = Array.from({ length: steps - doc.timeline.length }, (_, i): Feature => {
    return { id: `f${50 + i}`, type: "constructionPlane", name: `Ebene${i + 1}`, component: "root", visible: true, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: i + 1, unit: "mm" } } };
  });
  return { ...doc, timeline: [...doc.timeline, ...planes] };
}

const sync = (doc: HalfCubeDocument): CommandInput => ({ type: "model.sync", revision: 1, document: doc, purpose: "commit" });

describeUnless(skipUnlessNativeTesting, "progress of the native engine", () => {
  describe("a long rebuild", () => {
    it("goes through although it takes several times the limit, and says which step it is on", async () => {
      process.env[VARIABLE] = "400";
      const e = await startEngine(native);
      const seen: EngineProgress[] = [];
      const t0 = performance.now();
      // 12 steps of 400 ms: 4.8 s with a limit of 1.5 s.
      const answer = (await e.client.request(sync(manySteps(12)), { timeoutMs: 1500, onProgress: (m) => m.type === "progress" && seen.push({ phase: m.phase, done: m.done, total: m.total }) }).reply).message;
      expect(performance.now() - t0).toBeGreaterThan(4500);
      expect(answer.type === "modelResult" && answer.outcome).toBe("ok");
      // The first half second says nothing (progressAfterMs); after it every step is announced before it starts, then the body.
      const steps = seen.filter((p) => p.phase === "steps");
      expect(steps.every((p) => p.total === 12)).toBe(true);
      expect(steps.map((p) => p.done)).toEqual(steps.map((_, i) => 12 - steps.length + i));
      expect(steps.length).toBeGreaterThanOrEqual(10);
      expect(seen.at(-1)).toEqual({ phase: "bodies", done: 0, total: 1 });
      expect(e.exits).toEqual([]);
      expect(e.schemaErrors).toEqual([]);
      await e.client.stop();
    }, 30_000);

    it("says nothing for work that is done quickly", async () => {
      delete process.env[VARIABLE];
      const e = await startEngine(native);
      const types: string[] = [];
      await e.client.request(sync(document(rectangle(3))), { onProgress: (m) => types.push(m.type) }).reply;
      expect(types).toEqual([]);
      await e.client.stop();
    }, 30_000);
  });

  it("a step that hangs is still found, its place is named, and the second time locks the document", async () => {
    process.env[VARIABLE] = "f55=600000";
    const e = await startEngine(native, { start: false });
    const command = sync(manySteps(12));
    for (const strike of [1, 2]) {
      await e.client.start();
      const error = await e.client.request(command, { timeoutMs: 1500 }).reply.catch((x: unknown) => x);
      expect(error).toBeInstanceOf(EngineCrashedError);
      const info = (error as EngineCrashedError).info;
      expect(info.kind).toBe("hang");
      expect(info.message).toMatch(/model\.sync \(request \d+\)/);
      expect(info.culprit).toMatchObject({ type: "model.sync", strikes: strike, userCancelled: false });
    }
    await e.client.start();
    await expect(e.client.request(command).reply).rejects.toBeInstanceOf(EngineRefusedError);
    await e.client.stop();
  }, 60_000);
});
