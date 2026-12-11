// The minimum radius as the app asks for it, against the real engine (the build named by HC_ENGINE_TESTING_EXE): the request the entry sends, the answer read
// back, the radii of a torus, a sphere and a cylinder by formula, the answer's mesh key tied to the body of its model.sync, a request that names a face the body
// has not, and a body the model does not have. The geometry itself (free-form faces, cones, fillets, many faces) is tested in
// engine/tests/unit/inspect/min_radius_test.cpp. Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { SurfaceAsk } from "../../../app/src/analyses/common/surfaces.ts";
import { radiusWant, type RadiusAnswer } from "../../../app/src/analyses/minRadius/request.ts";
import { radiusFacts, smallestSpot } from "../../../app/src/analyses/minRadius/scale.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import type { AnalysisService } from "../../../app/src/model/analysis-service.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeTestingExe, skipUnlessNativeTesting } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeTesting, "the minimum radius against the real engine", () => {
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
  /** The request the entry makes for a body, with the body as the model has it. */
  const ask = (model: ModelResult, faces: string[] | null = null, id = "b2"): Promise<RadiusAnswer> => {
    const body = model.bodies.find((b) => b.bodyId === id)!;
    return radiusWant({ body: { id, meshKey: body.meshKey }, faces } as unknown as SurfaceAsk).ask(service());
  };

  it("gives a torus its tube radius everywhere convex and, at the equator of its hole, the major radius less the tube radius concave", async () => {
    const model = await sync(KIND_SAMPLES.torus());
    expect(model.outcome).toBe("ok");
    const answer = await ask(model);
    expect(answer).toMatchObject({ body: "b2", meshKey: model.bodies.find((b) => b.bodyId === "b2")!.meshKey, missingFaces: [] });
    const facts = radiusFacts([{ body: answer.body, faces: answer.faces }]);
    // The sample torus has a major diameter of 30 and a minor one of 6: the tube radius is 3 and the hole's equator is 15 - 3 = 12 from the axis.
    expect(facts.convex).toMatchObject({ exact: true });
    expect(facts.convex!.radius).toBeCloseTo(3, 9);
    expect(facts.concave!.radius).toBeCloseTo(12, 9);
    expect(Math.hypot(facts.concave!.point.x, facts.concave!.point.y)).toBeCloseTo(12, 6);
    expect(smallestSpot(facts, "both")).toMatchObject({ side: "convex" });
    expect(engine.schemaErrors).toEqual([]);
  });

  it("gives a sphere and a cylinder their own radius, on the convex side only, and says nothing of the flat faces", async () => {
    for (const [sample, radius] of [[KIND_SAMPLES.sphere, 5], [KIND_SAMPLES.cylinder, 5]] as const) {
      const answer = await ask(await sync(sample()));
      const facts = radiusFacts([{ body: "b2", faces: answer.faces }]);
      expect(facts.convex!.radius).toBeCloseTo(radius, 9);
      expect(facts.concave).toBeNull();
      for (const f of answer.faces.filter((x) => x.surface === "plane")) expect([f.convex, f.concave]).toEqual([undefined, undefined]);
    }
  });

  it("answers for the faces that are named, in the order of the request, and says which names the body does not have", async () => {
    const model = await sync(KIND_SAMPLES.cylinder());
    const all = await ask(model);
    const wall = all.faces.find((f) => f.surface === "cylinder")!;
    const answer = await ask(model, [wall.name, "nope"]);
    expect(answer.faces.map((f) => f.name)).toEqual([wall.name]);
    expect(answer.missingFaces).toEqual(["nope"]);
  });

  it("names the version of the body it was made for: another model gives another mesh key", async () => {
    const first = await sync(KIND_SAMPLES.extrude());
    const a = await ask(first, null, "b1");
    const second = await sync(KIND_SAMPLES.scale());
    expect(a.meshKey).toBe(first.bodies.find((b) => b.bodyId === "b1")!.meshKey);
    expect(second.bodies.find((b) => b.bodyId === "b1")!.meshKey).not.toBe(a.meshKey);
  });

  it("refuses a body the model does not have with the engine's error", async () => {
    await sync(KIND_SAMPLES.extrude());
    await expect(radiusWant({ body: { id: "gone", meshKey: "x" }, faces: null } as unknown as SurfaceAsk).ask(service())).rejects.toMatchObject({ code: "unknown_body" });
    engine.schemaErrors.length = 0;
  });
});
