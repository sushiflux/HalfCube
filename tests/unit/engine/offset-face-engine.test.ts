// The offset face step as the app writes it, against the real engine (release build): the step the dialog and the commands make (also the one
// "Drücken/Ziehen" writes) moves the top of the box, the body keeps its id and every face its name, a preview of the same document gives the same
// answer as OK, and a move through the body is a problem the dialog can word with its limit. The geometry itself is tested in
// engine/tests/unit/features/offset_face_test.cpp; this holds the app's document to it. Skipped, with the reason in the name, when the engine build is
// missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { offsetFaceFeature, withOffsetFace } from "../../../app/src/steps/offsetFace/feature.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { FACE, KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "the offset face step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The box b1 (60 x 40 x 10 from the origin) with an offset step of its top after it. */
  const documentWith = (distance: number, tool: "offsetFace" | "pressPull" = "offsetFace") =>
    withOffsetFace(KIND_SAMPLES.extrude(), offsetFaceFeature({ id: "f11", name: "Fläche versetzen1", faces: [FACE], distance: mmQ(distance), tool }, { component: "root" }));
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
  const faceNames = (r: ModelResult, id: string) => body(r, id).faces.map((f) => f.name).sort();

  it("moves the top out and in: the body keeps its id and every face its name", async () => {
    const before = await sync(KIND_SAMPLES.extrude());
    for (const [distance, height] of [
      [5, 15],
      [-4, 6],
    ] as const) {
      const after = await sync(documentWith(distance));
      expect(after.outcome).toBe("ok");
      expect(after.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
      expect(body(after, "b1").volume).toBeCloseTo(60 * 40 * height, 6);
      expect(body(after, "b1").bbox.max.z).toBeCloseTo(height, 9);
      expect(faceNames(after, "b1")).toEqual(faceNames(before, "b1"));
    }
  });

  it("gives the same body for the step Drücken/Ziehen writes, and a preview like OK", async () => {
    const offset = await sync(documentWith(3));
    const pressPull = await sync(documentWith(3, "pressPull"));
    expect(body(pressPull, "b1").meshKey).toBe(body(offset, "b1").meshKey);
    const preview = await sync(documentWith(3), "preview", ["f11"]);
    expect(preview.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(preview, "b1").bbox).toEqual(body(offset, "b1").bbox);
    expect(body(preview, "b1").preview).toBe(true);
  });

  it("refuses a move through the body with its limit, worded for the dialog, and keeps the body as it was", async () => {
    const result = await sync(documentWith(-10));
    const step = result.steps.find((s) => s.featureId === "f11")!;
    expect(step.state).toBe("error");
    expect(step.problem?.code).toBe("offset_face_through");
    expect(step.problem?.refs?.[0]).toBe("b1");
    expect(step.problem?.values?.["allowed"]).toBeCloseTo(9.99, 12);
    expect(body(result, "b1").volume).toBeCloseTo(60 * 40 * 10, 6);
    const { t } = makeState("de");
    expect(problemText(t, step.problem!, (id) => id, { decimalComma: true })).toContain("höchstens 9,99 mm");
    expect(engine.schemaErrors).toEqual([]);
  });
});
