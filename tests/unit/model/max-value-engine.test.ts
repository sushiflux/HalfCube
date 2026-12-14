// The search for the largest value against the real native engine (release build): in a model whose dimensions and numbers carry formulas, the search
// must find the steps before it in the engine's cache (they are cached by what model.sync was sent, which has no formulas) and so finds the limit. Skipped,
// with the reason in the name, when the engine build is missing (tests/unit/engine/helpers/builds.ts); HC_ENGINE_RELEASE_EXE points at another build.
import { afterAll, beforeAll, expect, it } from "vitest";
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Feature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import type { MaxResult } from "../../../app/src/model/max-value.ts";
import { mmQ } from "../../fixtures/engine/cases.ts";
import { EDGE, KIND_SAMPLES } from "../../fixtures/kinds/samples.ts";
import { describeUnless, nativeReleaseExe, skipUnlessNativeRelease } from "../engine/helpers/builds.ts";
import { startEngine, type TestEngine } from "../engine/helpers/harness.ts";
import { until } from "../engine/helpers/model-contract.ts";
import { realLink } from "./real-engine-link.ts";

const SLOW = 40_000;
/**
 * The engine time the search may take here. The dialogs give it 2 s (MAX_TIME_BUDGET_MS), which is the contract that keeps the view smooth and is measured by the
 * E2E spec max-value (max-value-smooth); this test is about finding the steps before in the cache of the sync with formulas in the model, not about speed, and
 * a search whose clock runs while the other test files of a full run load every core ended "unknown / time" twice. A budget of its own keeps the assertion.
 */
const SEARCH_BUDGET_MS = 20_000;

/** The box of the samples (60 x 40 x 10) with a formula on a dimension of its sketch, on the extrusion and on the radius of the fillet f11 of its end edge. */
function boxWithFormulas(): HalfCubeDocument {
  const doc = KIND_SAMPLES.extrude();
  const fillet = { id: "f11", type: "fillet", name: "Abrunden1", component: "root", sets: [{ edges: [EDGE], radius: { ...mmQ(2), expression: "10 mm / 5" } }] } as Feature;
  return {
    ...doc,
    timeline: [
      ...doc.timeline.map((f): Feature => {
        if (f.type === "sketch") {
          const { sketch } = f;
          return { ...f, sketch: { ...sketch, constraints: sketch.constraints.map((c) => (c.id === "d1" && "value" in c ? { ...c, value: { ...c.value, expression: "30 mm * 2" } } : c)) } };
        }
        return f.type === "extrude" ? { ...f, distance: { ...mmQ(10), expression: "5 mm * 2" } } : f;
      }),
      fillet,
    ],
  };
}

describeUnless(skipUnlessNativeRelease, "the largest value against the real engine", () => {
  let engine: TestEngine;
  beforeAll(async () => {
    engine = await startEngine({ kind: "native", path: nativeReleaseExe });
  });
  afterAll(async () => {
    await engine.client.stop();
  });

  it("finds the largest fillet radius of a model with formulas (the steps before come from the cache of the sync)", async () => {
    const m = new HalfCubeModelImpl(realLink(engine), createEmptyDocument({ rootName: "Teil", documentId: "doc-max-value-engine" }), {
      names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` },
    });
    try {
      m.document.commit(boxWithFormulas());
      const document = m.document.getSnapshot();
      expect(JSON.stringify(document)).toContain("30 mm * 2");
      await until(m.subscribeModel, () => m.getModelView(), (v) => !v.pending && v.steps.some((s) => s.featureId === "f11" && s.state === "ok"), "the box with its fillet built");
      const shown = m.maxValues.shown.document();
      expect(shown, "the sync of the document was answered").not.toBeNull();
      const answers: MaxResult[] = [];
      let wake: () => void = () => undefined;
      const off = m.maxValues.watch(
        { document: shown!, accuracy: m.maxValues.shown.accuracy(), step: "f11", field: "sets[0].radius", isolate: "sets[0].edges", direction: "up", tolerance: 0.01, knownValid: 2, budgetMs: SEARCH_BUDGET_MS },
        (r) => {
          answers.push(r);
          wake();
        },
      );
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`no answer: ${JSON.stringify(answers)}`)), 30_000);
        wake = () => {
          if (answers.at(-1)?.state === "calc") return;
          clearTimeout(timer);
          resolve();
        };
        wake();
      });
      off();
      const last = answers.at(-1)!;
      // Not "unknown / failed" (the engine found no cached steps and tried nothing): the search found the place where the radius stops building.
      expect(last).toMatchObject({ state: "found", valid: expect.toSatisfy((v: number) => v > 2), invalid: expect.toSatisfy((v: number) => v > 2) });
      const { valid, invalid } = last as Extract<MaxResult, { state: "found" }>;
      expect(invalid - valid).toBeLessThanOrEqual(0.02);
      expect(engine.schemaErrors).toEqual([]);
    } finally {
      m.dispose();
    }
  }, SLOW);
});
