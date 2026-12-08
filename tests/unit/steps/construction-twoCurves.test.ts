// The construction point "through two curves" on the app side: its texts in both languages (lines and circles count extended,
// other curves do not), the two curves and the crossing number as data, the command (the number counts from 1 in the field and from 0 in the step),
// and the engine's refusals (skew or parallel lines with their distance, curves that miss, a crossing number beyond the crossings) shown under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const l2: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l2" };
const settle = () => new Promise((r) => setTimeout(r, 0));
const noActions = {
  clear: () => undefined,
  clearPath: () => undefined,
  setPosition: () => undefined,
  setFlip: () => undefined,
  setWhichText: () => undefined,
  originPoint: () => undefined,
  number: { unit: "mm", unitName: "Millimeter", decimalComma: true, onText: () => undefined, names: null },
};

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPoint", defaultName: (n) => `Punkt${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

/** The engine's refusals of this step, as it words them (technical English text with the numbers in `values`). */
const REFUSALS: readonly { name: string; problem: (id: string) => Problem }[] = [
  {
    name: "skew lines",
    problem: (id) => ({ code: "datum_degenerate", message: "Construction point f9 cannot be made: its two lines are skew (4 mm apart at the closest), so they never cross; no point is made from the middle of their shortest connection.", refs: [id], values: { distance: 4 } }),
  },
  {
    name: "parallel lines",
    problem: (id) => ({ code: "datum_degenerate", message: "Construction point f9 cannot be made: its two lines are parallel (3 mm apart), so they never cross.", refs: [id], values: { distance: 3 } }),
  },
  {
    name: "curves that miss",
    problem: (id) => ({ code: "datum_degenerate", message: "Construction point f9 cannot be made: its two curves do not meet: they come as close as 2.5 mm (only lines and circles are taken beyond their ends).", refs: [id], values: { distance: 2.5 } }),
  },
  {
    name: "a crossing number beyond the crossings",
    problem: (id) => ({ code: "datum_degenerate", message: "Construction point f9 cannot be made: it asks for crossing 3, but its two curves cross in only 2 places.", refs: [id], values: { count: 2 } }),
  },
];

describe("the texts of the point through two curves", () => {
  it("say what is crossed and that only lines and circles run beyond their ends, in both languages, none of them a missing key", () => {
    for (const key of ["toolTwoCurves", "toolTwoCurvesTip", "curve1", "curve2", "noCurve", "curveTip", "hintTwoCurves", "which", "whichLabel", "whichTip", "whichInvalid"] as const) {
      const de = t(`steps.constructionPoint.${key}`);
      const english = en(`steps.constructionPoint.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect(de).not.toBe(english);
    }
    expect(t("steps.constructionPoint.hintTwoCurves")).toContain("verlängert");
    expect(en("steps.constructionPoint.hintTwoCurves")).toContain("extended");
    expect(t("steps.constructionPoint.whichTip")).toContain("ersten Kurve");
    expect(en("steps.constructionPoint.whichTip")).toContain("first curve");
    // The room under the fields holds the hint and the refusal of the number, so the dialog does not jump.
    expect(messageReserve(t, "twoCurves", true)).toEqual(expect.arrayContaining([t("steps.constructionPoint.hintTwoCurves"), t("steps.constructionPoint.whichInvalid")]));
  });
});

describe("the number of crossings in the browse bar", () => {
  const fieldOf = (state: ReturnType<DatumCommand["getState"]>, translate: typeof t, model: ReturnType<typeof setup>["model"]) =>
    datumFields(translate, state, datumWords(translate, model.document.getSnapshot()), noActions).find((f) => f.id === "which");

  it("says how many there are in the middle, once the engine has built the point, in both languages", async () => {
    const { command, model } = setup({ stepExtra: (st) => (st.type === "constructionPoint" ? { datum: { kind: "point", origin: { x: 1, y: 2, z: 3 }, crossings: 3 } } : null) });
    command.begin("twoCurves");
    expect(fieldOf(command.getState(), t, model)).toMatchObject({ type: "browse", text: "1 von –" });
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    await settle();
    expect(fieldOf(command.getState(), t, model)).toMatchObject({ type: "browse", text: "1 von 3", announce: "Schnittpunkt 1 von 3" });
    expect(fieldOf(command.getState(), en, model)).toMatchObject({ text: "1 of 3", announce: "Crossing 1 of 3" });
    command.cancel();
  });

  it("shows no count for a step the engine built without one, and keeps the buttons off", async () => {
    const { command, model } = setup();
    command.begin("twoCurves");
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    await settle();
    const field = fieldOf(command.getState(), t, model);
    expect(field).toMatchObject({ text: "1 von –" });
    expect(field).toMatchObject({ prev: { label: "Vorheriger Schnittpunkt" }, next: { label: "Nächster Schnittpunkt" } });
    expect((field as { prev: { onPress?: unknown } }).prev.onPress).toBeUndefined();
    command.cancel();
  });
});

describe("the command of the point through two curves", () => {
  it("starts at the first crossing, lists the two curves and the number, and makes the point in one undo step", async () => {
    const { command, store, model } = setup();
    const depth = undoDepth(store);
    command.begin("twoCurves");
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPoint.hintTwoCurves"));
    const fields = datumFields(t, command.getState(), datumWords(t, model.document.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["curve1", "curve2", "which"]);
    expect(fields[2]).toMatchObject({ type: "browse", text: "1 von –", testId: "construction-which" });
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "twoCurves", curve1: l1, curve2: l2 });
  });

  it("counts the number from 1 in the field and from 0 in the step, and edit opens it with the field as typed", async () => {
    const { command, store } = setup();
    command.begin("twoCurves");
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    command.setWhichText("2");
    await settle();
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "twoCurves", curve1: l1, curve2: l2, which: 1 });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", whichText: "2", whichOk: true, extras: { which: 1 }, refs: { curve1: l1, curve2: l2 } });
    command.cancel();
  });

  it("holds OK back for a number that is no whole number from 1 and says so before the engine is asked", async () => {
    const { command } = setup();
    command.begin("twoCurves");
    command.setRef("curve1", l1);
    command.setRef("curve2", l2);
    for (const bad of ["0", "-2", "1,5", "abc", ""]) {
      command.setWhichText(bad);
      expect([bad, canConfirm(command.getState())]).toEqual([bad, false]);
      expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPoint.whichInvalid"), problem: true });
      expect(datumMessage(en, command.getState(), false)).toEqual({ text: en("steps.constructionPoint.whichInvalid"), problem: true });
    }
    command.cancel();
  });

  for (const refusal of REFUSALS) {
    it(`shows the engine's refusal for ${refusal.name} with its code and text under the dialog and keeps the document`, async () => {
      const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPoint" ? refusal.problem(st.id) : null) });
      const before = store.getSnapshot();
      command.begin("twoCurves");
      command.setRef("curve1", l1);
      command.setRef("curve2", l2);
      await settle();
      const message = refusal.problem("x").message;
      for (const lang of [t, en] as const) {
        const failure = failureText(lang, command.getState(), model.document.getSnapshot(), true);
        expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
        expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
        expect(failure?.reason).toBeTruthy();
      }
      expect(await command.confirm()).toBe(false);
      expect(store.getSnapshot()).toBe(before);
      command.cancel();
    });
  }
});
