// The overlap check as the app asks for it, against the real engine (the build named by HC_ENGINE_TESTING_EXE): the request the entry sends, the buffers the
// answer arrives in, the volume and the box of an overlap counted by formula from the boxes of the two bodies, the stamps tied to the meshes of the model.sync, a
// body the model does not have, and the answer for another version of the model. The geometry itself (touching, nested, several places, tiny overlaps, free-form,
// the limit) is tested in engine/tests/unit/inspect/interference_test.cpp. Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import { interferenceReply } from "../../../app/src/analyses/interference/content.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeTesting, "the overlap check against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeTestingExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  const sync = async (document: unknown): Promise<ModelResult> => (await engine.client.request({ type: "model.sync", revision: revision++, document: document as never, purpose: "commit", noCache: true }).reply).message;
  const ask = (bodies: string[]) => engine.client.request({ type: "inspect.interference", bodies }).reply;

  it("finds the box the two bodies share: volume and box by formula, a mesh of twelve triangles, and the stamps of the model's meshes", async () => {
    const model = await sync(KIND_SAMPLES.box());
    expect(model.outcome).toBe("ok");
    const [a, b] = ["b1", "b2"].map((id) => model.bodies.find((x) => x.bodyId === id)!);
    const lo = (k: "x" | "y" | "z") => Math.max(a!.bbox.min[k], b!.bbox.min[k]);
    const hi = (k: "x" | "y" | "z") => Math.min(a!.bbox.max[k], b!.bbox.max[k]);
    const expected = (hi("x") - lo("x")) * (hi("y") - lo("y")) * (hi("z") - lo("z"));
    expect(expected).toBeGreaterThan(0);

    const { message, payload } = await ask(["b1", "b2"]);
    const reply = interferenceReply(message, payload);
    expect(reply.kind).toBe("result");
    if (reply.kind !== "result") return;
    expect(reply.bodies).toEqual([{ body: "b1", meshKey: a!.meshKey }, { body: "b2", meshKey: b!.meshKey }]);
    expect(reply.pairs).toHaveLength(1);
    const pair = reply.pairs[0]!;
    expect([pair.a, pair.b]).toEqual(["b1", "b2"]);
    expect(Math.abs(pair.volume - expected) / expected).toBeLessThan(1e-9);
    for (const k of ["x", "y", "z"] as const) {
      expect(pair.bbox.min[k]).toBeCloseTo(lo(k), 9);
      expect(pair.bbox.max[k]).toBeCloseTo(hi(k), 9);
    }
    // A box has six faces of two triangles; the buffers are views on the payload.
    expect(pair.indices.length / 3).toBe(12);
    expect(pair.positions.length).toBe(pair.normals.length);
    expect(pair.positions.buffer).toBe(payload);
    expect(reply.failed).toEqual([]);
    expect(reply.touching).toEqual([]);
    expect(engine.schemaErrors).toEqual([]);
  });

  it("names the version of the model it was computed on: another model gives other stamps", async () => {
    const first = await sync(KIND_SAMPLES.box());
    const a = await ask(["b1", "b2"]);
    expect(a.message.bodies.map((s) => s.meshKey)).toEqual(["b1", "b2"].map((id) => first.bodies.find((x) => x.bodyId === id)!.meshKey));
    const second = await sync(KIND_SAMPLES.cylinder());
    const b = await ask(["b1", "b2"]);
    expect(b.message.revision).toBeGreaterThan(a.message.revision);
    expect(b.message.bodies.map((s) => s.meshKey)).toEqual(["b1", "b2"].map((id) => second.bodies.find((x) => x.bodyId === id)!.meshKey));
  });

  it("refuses a body the model does not have, with the engine's error", async () => {
    await sync(KIND_SAMPLES.box());
    await expect(ask(["b1", "gone"])).rejects.toMatchObject({ code: "unknown_body" });
  });
});
