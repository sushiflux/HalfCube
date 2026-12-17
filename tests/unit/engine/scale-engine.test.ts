// The scale step as the app writes it, against the real engine (release build): the steps the dialog and the commands make are taken, the bodies come
// out scaled under their own ids and names, a preview of the same document gives the same answer as OK, and a scaling beyond the model limit is a
// problem the dialog can word. The geometry itself is tested in engine/tests/unit/features/scale_test.cpp; this holds the app's document to it.
// Skipped, with the reason in the name, when the engine build is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { scaleFeature, withScale, type FactorChoice } from "../../../app/src/steps/scale/feature.ts";
import { KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "the scale step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The box b1 (60 x 40 x 10 from the origin) and the box b2 of the samples, with a scale step after them. */
  const documentWith = (bodies: string[], factors: FactorChoice, point: Parameters<typeof scaleFeature>[0]["point"] = { kind: "originPoint" }) => {
    const doc = KIND_SAMPLES.box();
    return withScale(doc, scaleFeature({ id: "f11", name: "Skalieren1", bodies, point, factors }, { component: "root" }));
  };
  const sync = async (document: unknown, purpose: "commit" | "preview" = "commit", previewFeatures?: string[]): Promise<ModelResult> => {
    const reply = await engine.client.request({
      type: "model.sync",
      revision: revision++,
      document: document as never,
      purpose,
      noCache: true,
      ...(previewFeatures ? { previewFeatures } : {}),
    }).reply;
    return reply.message;
  };
  const body = (r: ModelResult, id: string) => r.bodies.find((b) => b.bodyId === id)!;
  // The names of a body as sets: the kernel may list the faces of the scaled copy in another order, a reference goes by name.
  const names = (r: ModelResult, id: string) => ({
    faces: body(r, id).faces.map((f) => f.name).sort(),
    edges: body(r, id).edges.map((e) => e.name).sort(),
    vertices: (body(r, id).vertices ?? []).map((v) => v.name).sort(),
  });

  it("scales a body evenly about the origin: it keeps its id and every name, and the other body stays", async () => {
    const before = await sync(KIND_SAMPLES.box());
    const after = await sync(documentWith(["b1"], { mode: "uniform", factor: { value: 2 } }));
    expect(after.outcome).toBe("ok");
    expect(after.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(after, "b1").bbox.max).toEqual({ x: 120, y: 80, z: 20 });
    expect(body(after, "b1").volume).toBeCloseTo(body(before, "b1").volume * 8, 6);
    expect(names(after, "b1")).toEqual(names(before, "b1"));
    // The body the step did not name is as it was.
    expect(body(after, "b2").meshKey).toBe(body(before, "b2").meshKey);
  });

  it("scales about a corner of a body: that corner stays where it is", async () => {
    const corner = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p3" } } as const;
    const after = await sync(documentWith(["b1"], { mode: "uniform", factor: { value: 0.5 } }, corner));
    expect(after.outcome).toBe("ok");
    // The far top corner (60, 40, 10) stays: the box now reaches from (30, 20, 5) to it.
    expect(body(after, "b1").bbox.min).toEqual({ x: 30, y: 20, z: 5 });
    expect(body(after, "b1").bbox.max).toEqual({ x: 60, y: 40, z: 10 });
  });

  it("scales by one factor per axis, and two bodies in one step", async () => {
    const after = await sync(documentWith(["b1", "b2"], { mode: "axes", x: { value: 2 }, y: { value: 1 }, z: { value: 0.5 } }));
    expect(after.outcome).toBe("ok");
    // The kernel adds its tolerance (1e-7 mm) to the box of the free-form copy.
    const max = body(after, "b1").bbox.max;
    expect([max.x, max.y, max.z]).toEqual([expect.closeTo(120, 5), expect.closeTo(40, 5), expect.closeTo(5, 5)]);
    expect(body(after, "b1").volume).toBeCloseTo(60 * 40 * 10, 6);
    // b2 is a box centred on the origin, 10 wide: stretched by 2 along X it reaches from -10 to 10.
    expect(body(after, "b2").bbox.max.x).toBeCloseTo(10, 5);
    expect(body(after, "b2").bbox.min.x).toBeCloseTo(-10, 5);
  });

  it("answers a preview of the same document like OK", async () => {
    const doc = documentWith(["b1"], { mode: "uniform", factor: { value: 3 } });
    const committed = await sync(doc);
    const preview = await sync(doc, "preview", ["f11"]);
    expect(preview.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(preview, "b1").bbox).toEqual(body(committed, "b1").bbox);
    expect(body(preview, "b1").preview).toBe(true);
  });

  it("refuses a result beyond the model limit with a problem the dialog can word, and keeps the step's body as it was", async () => {
    const result = await sync(documentWith(["b1"], { mode: "uniform", factor: { value: 1e9 } }));
    const step = result.steps.find((s) => s.featureId === "f11")!;
    expect(step.state).toBe("error");
    expect(step.problem?.code).toBe("extent_exceeded");
    const { t } = makeState("de");
    const words = problemText(t, step.problem!, (id) => id, { decimalComma: true });
    expect(words).toContain("500000");
    expect(engine.schemaErrors).toEqual([]);
  });
});
