// The crash note with the real native engine: a step that ends the engine at every rebuild. The testing build crashes in the
// step named by the environment variable HALFCUBE_TEST_CRASH_STEP; the note it writes to stderr must reach the page in the exit report
// (every time, not only when the pipe happens to be drained before the exit is reported), the client counts no strike for it, and the
// same document with the step listed in crashedSteps builds without it.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { CommandInput } from "../../../app/src/engine/client.ts";
import { EngineCrashedError } from "../../../app/src/engine/errors.ts";
import { document, rectangle } from "../../fixtures/engine/cases.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine } from "./helpers/harness.ts";

const native = { kind: "native" as const, path: nativeTestingExe };

const sync = (extra: Record<string, unknown> = {}): CommandInput =>
  ({ type: "model.sync", revision: 1, document: document(rectangle(3)), purpose: "commit", ...extra });

let before: string | undefined;
beforeAll(() => {
  before = process.env.HALFCUBE_TEST_CRASH_STEP;
  process.env.HALFCUBE_TEST_CRASH_STEP = "f2";
});
afterAll(() => {
  if (before === undefined) delete process.env.HALFCUBE_TEST_CRASH_STEP;
  else process.env.HALFCUBE_TEST_CRASH_STEP = before;
});

describeUnless(skipUnlessNativeTesting, "the crash note of the native engine", () => {
  it("reaches the page in the exit report every time, and the crashed step is no strike", async () => {
    const e = await startEngine(native, { start: false });
    for (let i = 0; i < 12; i++) {
      await e.client.start();
      const error = await e.client.request(sync()).reply.catch((x: unknown) => x);
      expect(error, `crash ${i + 1}`).toBeInstanceOf(EngineCrashedError);
      const info = (error as EngineCrashedError).info;
      expect(info.kind).toBe("exit");
      expect(info.code, `exit code of crash ${i + 1}`).toBe(0xc0000005);
      expect(info.diagnostics, `stderr of crash ${i + 1}`).toContain("halfcube-engine: crashed in step f2 (building it)");
      expect(info.crashedStep, `crash ${i + 1}`).toEqual({ id: "f2", body: null });
      expect(info.culprit).toMatchObject({ type: "model.sync", userCancelled: false, stepLeftOut: true, strikes: 0 });
    }
    // Twelve crashes of the same content: the hang guard never locked it, the same command is still sent.
    expect(e.client.hangGuard.empty).toBe(true);
    expect(e.client.refusal(sync())).toBeNull();
    expect(e.schemaErrors).toEqual([]);
  }, 120_000);

  it("builds the same document without the listed step: it fails with step_crashed and nothing else is lost", async () => {
    const e = await startEngine(native);
    const answer = (await e.client.request(sync({ crashedSteps: ["f2"] })).reply).message;
    expect(answer.type).toBe("modelResult");
    if (answer.type !== "modelResult") return;
    expect(answer.steps.map((s) => [s.featureId, s.state])).toEqual([
      ["f1", "ok"],
      ["f2", "error"],
    ]);
    expect(answer.steps[1]!.problem).toMatchObject({ code: "step_crashed", refs: ["f2"] });
    expect(answer.bodies).toEqual([]);
    expect(e.schemaErrors).toEqual([]);
    await e.client.stop();
  }, 60_000);
});
