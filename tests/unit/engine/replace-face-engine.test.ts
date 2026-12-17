// The replace face step as the app writes it, against the real engine (release build): the step the dialog and the commands make replaces the top of
// the box by a construction plane, the body keeps its id, the side faces keep their names and the top is named <step>:target, a preview of the same
// document gives the same answer as OK, and a target that runs along the normal is a problem the dialog can word. The geometry itself is tested in
// engine/tests/unit/features/replace_face_test.cpp; this holds the app's document to it. Skipped, with the reason in the name, when the engine build
// is missing (helpers/builds.ts).
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Feature, GeomRef } from "../../../app/src/document/types.ts";
import type { ModelResult } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { problemText } from "../../../app/src/model/texts.ts";
import { replaceFaceFeature, withReplaceFace } from "../../../app/src/steps/replaceFace/feature.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { FACE, KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "./helpers/builds.ts";
import { startEngine, type TestEngine } from "./helpers/harness.ts";

describeUnless(skipUnlessNativeRelease, "the replace face step against the real engine", () => {
  let engine: TestEngine;
  let revision = 1;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  /** The box b1 (60 x 40 x 10 from the origin), a plane f10 parallel to xy at `height`, and a replace of the box's top by `target`. */
  const documentWith = (height: number, target: GeomRef = { kind: "construction", step: "f10" }) => {
    const base = KIND_SAMPLES.extrude();
    const plane = {
      id: "f10",
      type: "constructionPlane",
      name: "Ebene1",
      component: "root",
      visible: true,
      definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mmQ(height) },
    } as Feature;
    return withReplaceFace({ ...base, timeline: [...base.timeline, plane] }, replaceFaceFeature({ id: "f11", name: "Fläche ersetzen1", faces: [FACE], target }, { component: "root" }));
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
  const faceNames = (r: ModelResult, id: string) => body(r, id).faces.map((f) => f.name).sort();

  it("grows the box up to the plane and cuts it back to it: the side faces keep their names, the top is the step's target", async () => {
    for (const height of [15, 4]) {
      const after = await sync(documentWith(height));
      expect(after.outcome).toBe("ok");
      expect(after.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
      expect(body(after, "b1").volume).toBeCloseTo(60 * 40 * height, 6);
      expect(faceNames(after, "b1")).toEqual(["f11:target", "f2:side:l1", "f2:side:l2", "f2:side:l3", "f2:side:l4", "f2:start"]);
    }
  });

  it("answers a preview of the same document like OK", async () => {
    const committed = await sync(documentWith(12));
    const preview = await sync(documentWith(12), "preview", ["f11"]);
    expect(preview.steps.find((s) => s.featureId === "f11")).toMatchObject({ state: "ok" });
    expect(body(preview, "b1").bbox).toEqual(body(committed, "b1").bbox);
    expect(body(preview, "b1").preview).toBe(true);
  });

  it("refuses a target along the normal of the face with a problem the dialog can word, and keeps the body as it was", async () => {
    const result = await sync(documentWith(15, { kind: "originPlane", plane: "xz" }));
    const step = result.steps.find((s) => s.featureId === "f11")!;
    expect(step.state).toBe("error");
    expect(step.problem?.code).toBe("replace_face_misses");
    expect(step.problem?.refs).toEqual(["b1", "f2:end"]);
    expect(body(result, "b1").volume).toBeCloseTo(60 * 40 * 10, 6);
    const { t } = makeState("de");
    const words = problemText(t, step.problem!, (id) => id, { decimalComma: true });
    expect(words).toContain("ganz überdeckt");
    expect(words).not.toContain("f2:");
    expect(engine.schemaErrors).toEqual([]);
  });
});
