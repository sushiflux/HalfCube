// The words of a failed step for the tree, the timeline and the problem list, and the cause of a step that only failed because of an
// earlier one (model/step-failures.ts finds the cause; this makes the sentences).
import { describe, expect, it } from "vitest";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { catalogues, formatMessage, lookup, type Translate } from "../../../app/src/i18n/core.ts";
import { stepFailure } from "../../../app/src/model/step-failures.ts";
import { failureWords, markerReason } from "../../../app/src/screens/main/step-failure-text.ts";

const german: Translate = (key, params) => formatMessage(lookup(catalogues.de, key), params);
const english: Translate = (key, params) => formatMessage(lookup(catalogues.en, key), params);
const name = (id: string) => ({ f2: "Extrusion1", f3: "Extrusion2", f4: "Extrusion3" })[id] ?? id;
const step = (featureId: string, state: StepStatus["state"], code?: string, refs?: string[]): StepStatus =>
  ({ featureId, state, ...(code ? { problem: { code, message: `engine: ${code}`, ...(refs ? { refs } : {}) } } : {}) }) as StepStatus;

describe("failureWords", () => {
  it.each(["face_not_found", "face_not_planar", "join_disjoint", "join_adds_nothing"])("%s: the step\x27s own reason in words, no cause line", (code) => {
    const failure = stepFailure([step("f2", "error", code)], "f2")!;
    for (const t of [german, english]) {
      const words = failureWords(t, failure, name);
      expect(words.reason).toBe(t(`model.problem.${code}` as never));
      expect(words.cause).toBeNull();
      expect(words.detail).toBeNull();
      expect(markerReason(words)).toBe(words.reason);
    }
  });

  it("a step that fails only because of an earlier one says which step to fix, in both languages, by name", () => {
    const steps = [step("f2", "error", "face_not_found"), step("f3", "error", "upstream_failed", ["f2"]), step("f4", "error", "upstream_failed", ["f3"])];
    const words = failureWords(german, stepFailure(steps, "f4")!, name);
    expect(words.cause).toBe("Ursache: Extrusion1");
    expect(words.reason).toContain("Extrusion2");
    expect(words.detail).toContain("Extrusion1");
    expect(words.detail).toContain(lookup(catalogues.de, "model.problem.face_not_found"));
    expect(markerReason(words)).toContain("Ursache: Extrusion1");
    expect(markerReason(failureWords(english, stepFailure(steps, "f4")!, name))).toContain("Cause: Extrusion1");
    expect(`${words.reason} ${words.cause} ${words.detail}`).not.toMatch(/\bf[234]\b/);
  });

  it("sketch_unsupported: a sketch the solver cannot map as it stands is said in words with the elements it names", () => {
    const failure = stepFailure([step("f1", "error", "sketch_unsupported", ["t1", "l1", "l2"])], "f1")!;
    const de = failureWords(german, failure, name);
    expect(de.reason).toContain("lässt sich so nicht lösen");
    expect(de.reason).toContain("t1, l1, l2");
    expect(de.reason).not.toContain("{refs}");
    const en = failureWords(english, failure, name);
    expect(en.reason).toContain("cannot be solved this way");
    expect(en.reason).toContain("t1, l1, l2");
  });

  it("a code this version does not know shows the engine\x27s own sentence", () => {
    const words = failureWords(german, stepFailure([step("f2", "error", "something_new")], "f2")!, name);
    expect(words.reason).toBe("engine: something_new");
  });
});
