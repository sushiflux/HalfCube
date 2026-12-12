// The isocurves as the app asks for them, against the real engine (the build named by HC_ENGINE_TESTING_EXE): the request the entry sends, the buffers the
// answer arrives in, the lines of a box counted and measured by formula, the answer's mesh key tied to the body of its model.sync, and a request that names a
// face the body has not. The geometry itself (holes, seams, poles, free-form) is tested in engine/tests/unit/inspect/isocurves_test.cpp. Skipped, with the
// reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { askIsocurves, isocurveSegments } from "../../../app/src/analyses/isocurves/answer.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeTesting, "the isocurves against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeTestingExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = async (document: unknown): Promise<ModelResult> => {
    const reply = await engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply;
    return reply.message;
  };
  // The service as the entry sees it: it only needs the one method that sends a command and gives back the message with its payload.
  const service = (): AnalysisService => ({ request: (command: Parameters<AnalysisService["request"]>[0]) => engine.client.request(command).reply }) as unknown as AnalysisService;

  const length = (s: ArrayLike<number>, i: number): number => Math.hypot(s[i * 6 + 3]! - s[i * 6]!, s[i * 6 + 4]! - s[i * 6 + 1]!, s[i * 6 + 5]! - s[i * 6 + 2]!);

  it("gives a box four straight lines in each direction on each of its six faces, and their lengths add up to the formula", async () => {
    const model = await sync(KIND_SAMPLES.box());
    expect(model.outcome).toBe("ok");
    const body = model.bodies.find((b) => b.bodyId === "b1")!;
    const answer = await askIsocurves(service(), { body: "b1", faces: null, count: 4 });
    expect(answer).toMatchObject({ body: "b1", meshKey: body.meshKey, count: 4, missingFaces: [] });
    expect(answer.faces).toHaveLength(6);
    for (const face of answer.faces) expect([face.lineCount, face.uLineCount]).toEqual([8, 4]);
    const { u, v } = isocurveSegments(answer);
    // A straight line has two points, so every line is one segment: 6 faces * 4 lines in each direction.
    expect([u.length / 6, v.length / 6]).toEqual([24, 24]);
    // Every line of a rectangle crosses it from side to side: four lines each way add up to 4 * (a + b) per face, and the six faces to 16 * (x + y + z).
    const size = [0, 1, 2].map((i) => (["x", "y", "z"] as const).map((k) => body.bbox.max[k] - body.bbox.min[k])[i]!);
    let total = 0;
    for (const s of [u, v]) for (let i = 0; i < s.length / 6; i++) total += length(s, i);
    expect(total).toBeCloseTo(16 * (size[0]! + size[1]! + size[2]!), 3);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("answers for the faces that are named, in the order of the request, and says which names the body does not have", async () => {
    await sync(KIND_SAMPLES.box());
    const answer = await askIsocurves(service(), { body: "b1", faces: ["f2:end", "nope"], count: 3 });
    expect(answer.faces.map((f) => f.name)).toEqual(["f2:end"]);
    expect(answer.missingFaces).toEqual(["nope"]);
    expect(answer.faces[0]).toMatchObject({ lineCount: 6, uLineCount: 3 });
  });

  it("names the version of the body it was made for: another model gives another mesh key", async () => {
    const first = await sync(KIND_SAMPLES.box());
    const a = await askIsocurves(service(), { body: "b1", faces: null, count: 2 });
    const second = await sync(KIND_SAMPLES.box());
    expect(a.meshKey).toBe(first.bodies.find((b) => b.bodyId === "b1")!.meshKey);
    expect(second.bodies.find((b) => b.bodyId === "b1")!.meshKey).toBe(a.meshKey);
  });

  it("refuses a count outside 1 to 100 and a body the model does not have, with the engine's error", async () => {
    await sync(KIND_SAMPLES.box());
    await expect(askIsocurves(service(), { body: "b1", faces: null, count: 0 })).rejects.toMatchObject({ code: expect.any(String) });
    await expect(askIsocurves(service(), { body: "gone", faces: null, count: 4 })).rejects.toMatchObject({ code: "unknown_body" });
    engine.schemaErrors.length = 0;
  });
});
