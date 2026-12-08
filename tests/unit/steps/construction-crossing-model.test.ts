// The choice of one crossing out of several ("Schnittpunkt k von n"): the five states, the circular paging, and the rule that the bar never stores a
// number that does not exist (OK stays held back for none, too large, or a field that holds no number).
import { describe, expect, it } from "vitest";
import type { Problem, StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import type { DatumState } from "../../../app/src/steps/construction-common/datum-command.ts";
import { crossingBuildable, crossingChoice, crossingCount } from "../../../app/src/steps/construction-common/crossing-model.ts";
import { canConfirm, datumFields, datumWords } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { START_EXTRAS } from "../../../app/src/steps/construction-common/methods.ts";
import { createEmptyDocument } from "../../../app/src/document/index.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const built = (n: number): StepStatus => ({ featureId: "f9", state: "ok", cached: false, ms: 0, datum: { kind: "point", origin: { x: 0, y: 0, z: 0 }, crossings: n } });
const refused = (reason: NonNullable<Problem["reason"]>, values?: Record<string, number>): StepStatus => {
  const problem: Problem = { code: "datum_degenerate", message: "refused", refs: ["f9"], reason, ...(values ? { values } : {}) };
  return { featureId: "f9", state: "error", cached: false, ms: 0, problem };
};
const view = (step: StepStatus | null): Pick<DatumState, "view">["view"] => ({ step, pending: false, error: null, invalid: null });
const pick = (whichText: string, step: StepStatus | null, whichOk = true) => crossingChoice({ whichText, whichOk, view: view(step) });

describe("the states of the crossing choice", () => {
  it("is unknown until the engine says how many crossings there are", () => {
    expect(pick("1", null)).toMatchObject({ kind: "unknown", n: null, prev: null, next: null });
    expect(crossingBuildable(pick("1", null))).toBe(true);
  });

  it("pages in a circle through n crossings", () => {
    expect(pick("3", built(10))).toEqual({ kind: "ok", k: 3, n: 10, prev: 2, next: 4 });
    expect(pick("1", built(10))).toMatchObject({ kind: "ok", prev: 10, next: 2 });
    expect(pick("10", built(10))).toMatchObject({ kind: "ok", prev: 9, next: 1 });
  });

  it("cannot page with one crossing or none", () => {
    expect(pick("1", built(1))).toMatchObject({ kind: "one", prev: null, next: null });
    expect(pick("1", built(0))).toMatchObject({ kind: "none", prev: null, next: null });
    expect(pick("1", refused("curves_parallel"))).toMatchObject({ kind: "none", n: 0 });
    expect(crossingBuildable(pick("1", built(0)))).toBe(false);
  });

  it("takes a number that is too large, or a field without a number, back into range from either button", () => {
    const refusal = refused("crossing_number_too_large", { count: 4 });
    expect(crossingCount(refusal)).toBe(4);
    expect(pick("7", refusal)).toMatchObject({ kind: "tooLarge", k: 7, n: 4, prev: 4, next: 1 });
    expect(pick("abc", built(4), false)).toMatchObject({ kind: "tooLarge", k: null, prev: 4, next: 1 });
    expect(crossingBuildable(pick("7", refusal))).toBe(false);
  });

  it("counts no crossings for a refusal that is not about crossings", () => {
    expect(crossingCount(refused("axes_nearly_parallel"))).toBeNull();
    expect(crossingCount(null)).toBeNull();
  });
});

describe("the browse field of the point through two curves", () => {
  const doc = createEmptyDocument({ rootName: "Teil", documentId: "x" });
  const state = (whichText: string, step: StepStatus | null, whichOk = true): DatumState => ({
    phase: "dialog",
    mode: "create",
    featureId: "f9",
    name: "Punkt 1",
    method: "twoCurves",
    refs: { curve1: { kind: "sketchCurve", sketch: "f1", curve: "l1" }, curve2: { kind: "sketchCurve", sketch: "f1", curve: "l2" } },
    text: "",
    value: null,
    extras: START_EXTRAS,
    whichText,
    whichOk,
    touched: false,
    view: view(step),
    confirming: false,
    failure: null,
  });
  const run = (translate: typeof t, s: DatumState, set: (text: string) => void) => {
    const noop = () => undefined;
    const fields = datumFields(translate, s, datumWords(translate, doc), { clear: noop, clearPath: noop, originPoint: noop, setPosition: noop, setFlip: noop, setWhichText: set, number: { unit: "mm", unitName: "Millimeter", decimalComma: true, onText: noop, names: null } });
    const field = fields.find((f) => f.id === "which");
    if (field?.type !== "browse") throw new Error("no browse field");
    return field;
  };

  it("shows k von n in both languages, and the buttons write the next number as text", () => {
    const chosen: string[] = [];
    const de = run(t, state("3", built(10)), (text) => chosen.push(text));
    expect(de).toMatchObject({ text: "3 von 10", announce: "Schnittpunkt 3 von 10" });
    expect(run(en, state("3", built(10)), () => undefined)).toMatchObject({ text: "3 of 10" });
    de.next.onPress?.();
    de.prev.onPress?.();
    expect(chosen).toEqual(["4", "2"]);
  });

  it("keeps the buttons off for one crossing and for none, and marks none and too large as invalid", () => {
    const one = run(t, state("1", built(1)), () => undefined);
    expect([one.prev.onPress, one.next.onPress]).toEqual([undefined, undefined]);
    expect(one.invalid).toBeFalsy();
    expect(run(t, state("1", built(0)), () => undefined)).toMatchObject({ invalid: true });
    expect(run(t, state("7", refused("crossing_number_too_large", { count: 4 })), () => undefined)).toMatchObject({ invalid: true, text: "7 von 4" });
  });

  it("never lets OK through for a number that does not exist, and lets it through once the number is back in range", () => {
    expect(canConfirm(state("7", refused("crossing_number_too_large", { count: 4 })))).toBe(false);
    expect(canConfirm(state("abc", built(4), false))).toBe(false);
    expect(canConfirm(state("1", built(0)))).toBe(false);
    expect(canConfirm(state("4", built(4)))).toBe(true);
  });
});
