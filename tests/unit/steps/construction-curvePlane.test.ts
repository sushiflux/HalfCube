// The construction point "at a curve and a plane" on the app side: its texts in both languages, the curve, the plane and the
// crossing number as data, the command (the number counts from 1 in the field and from 0 in the step), and the engine's refusals (a curve in the
// plane, a line parallel to it, a curve that misses it, a crossing number beyond the crossings) shown under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPoint, hasWhich, pointDefinition, slotForPick, slotsOf, START_EXTRAS } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } };
const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const top: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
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
const REFUSALS: readonly { name: string; message: string; values?: Record<string, number> }[] = [
  { name: "a curve that lies in the plane", message: "Construction point f9 cannot be made: its curve lies in its plane, so every point of the curve is a crossing and none is the one." },
  { name: "a line parallel to the plane", message: "Construction point f9 cannot be made: its line is parallel to its plane (6 mm away), so it never crosses it.", values: { distance: 6 } },
  {
    name: "a curve that misses the plane",
    message: "Construction point f9 cannot be made: its curve does not cross its plane: it comes as close as 1.5 mm (only a line and a circle are taken beyond their ends).",
    values: { count: 0, distance: 1.5 },
  },
  { name: "a crossing number beyond the crossings", message: "Construction point f9 cannot be made: it asks for crossing 4, but its curve crosses its plane in only 2 places.", values: { count: 2 } },
];

describe("the texts of the point at a curve and a plane", () => {
  it("say what is crossed and that only lines and circles run beyond their ends, in both languages, none of them a missing key", () => {
    for (const key of ["toolCurvePlane", "toolCurvePlaneTip", "curve", "noCurve", "curveTip", "plane", "noPlane", "planeTip", "hintCurvePlane", "which", "whichLabel", "whichTip", "whichInvalid"] as const) {
      const de = t(`steps.constructionPoint.${key}`);
      const english = en(`steps.constructionPoint.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect(de).not.toBe(english);
    }
    expect(t("steps.constructionPoint.hintCurvePlane")).toContain("verlängert");
    expect(en("steps.constructionPoint.hintCurvePlane")).toContain("extended");
    expect(messageReserve(t, "curvePlane", true)).toEqual(expect.arrayContaining([t("steps.constructionPoint.hintCurvePlane"), t("steps.constructionPoint.whichInvalid")]));
  });
});

describe("the point at a curve and a plane as data", () => {
  it("takes a curve, a plane and a crossing number that is written only when it is not the first", () => {
    expect(slotsOf("curvePlane").map((s) => s.key)).toEqual(["curve", "plane"]);
    expect(hasWhich("curvePlane")).toBe(true);
    expect(pointDefinition("curvePlane", { curve: edge })).toBeNull();
    expect(pointDefinition("curvePlane", { curve: edge, plane: xy })).toEqual({ kind: "curvePlane", curve: edge, plane: xy });
    expect(pointDefinition("curvePlane", { curve: l1, plane: top }, null, { ...START_EXTRAS, which: 2 })).toEqual({ kind: "curvePlane", curve: l1, plane: top, which: 2 });
    expect(formOfPoint({ kind: "curvePlane", curve: l1, plane: top, which: 2 })).toEqual({ method: "curvePlane", refs: { curve: l1, plane: top }, value: null, extras: { which: 2 } });
    expect(formOfPoint({ kind: "curvePlane", curve: l1, plane: top })?.extras).toEqual({ which: 0 });
  });

  it("sends a click to its own slot: a curve to the curve, a plane or flat face to the plane", () => {
    expect(slotForPick("curvePlane", {}, { asCurve: l1 })).toEqual({ key: "curve", geom: l1 });
    expect(slotForPick("curvePlane", {}, { asPlane: xy })).toEqual({ key: "plane", geom: xy });
    expect(slotForPick("curvePlane", { curve: l1 }, { asPlane: top })).toEqual({ key: "plane", geom: top });
    expect(slotForPick("curvePlane", { curve: l1, plane: xy }, { asCurve: edge })).toEqual({ key: "curve", geom: edge });
  });
});

describe("the command of the point at a curve and a plane", () => {
  it("lists the curve, the plane and the number, and makes the point in one undo step", async () => {
    const { command, store, model } = setup();
    const depth = undoDepth(store);
    command.begin("curvePlane");
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPoint.hintCurvePlane"));
    const fields = datumFields(t, command.getState(), datumWords(t, model.document.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["curve", "plane", "which"]);
    expect(fields[2]).toMatchObject({ type: "browse", text: "1 von –", testId: "construction-which" });
    command.setRef("curve", l1);
    command.setRef("plane", xy);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPointFeature).definition).toEqual({ kind: "curvePlane", curve: l1, plane: xy });
  });

  it("counts the number from 1 in the field and from 0 in the step, and edit opens it with the field as typed", async () => {
    const { command, store } = setup();
    command.begin("curvePlane");
    command.setRef("curve", l1);
    command.setRef("plane", xy);
    command.setWhichText("3");
    await settle();
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "curvePlane", curve: l1, plane: xy, which: 2 });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", whichText: "3", whichOk: true, extras: { which: 2 }, refs: { curve: l1, plane: xy } });
    command.cancel();
  });

  it("holds OK back for a crossing number that is no whole number from 1", () => {
    const { command } = setup();
    command.begin("curvePlane");
    command.setRef("curve", l1);
    command.setRef("plane", xy);
    for (const bad of ["0", "-1", "2,5", "x", ""]) {
      command.setWhichText(bad);
      expect([bad, canConfirm(command.getState())]).toEqual([bad, false]);
      expect(datumMessage(en, command.getState(), false)).toEqual({ text: en("steps.constructionPoint.whichInvalid"), problem: true });
    }
    command.cancel();
  });

  for (const refusal of REFUSALS) {
    it(`shows the engine's refusal for ${refusal.name} with its code and text under the dialog and keeps the document`, async () => {
      const problem = (id: string): Problem => ({ code: "datum_degenerate", message: refusal.message, refs: [id], ...(refusal.values ? { values: refusal.values } : {}) });
      const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPoint" ? problem(st.id) : null) });
      const before = store.getSnapshot();
      command.begin("curvePlane");
      command.setRef("curve", l1);
      command.setRef("plane", xy);
      await settle();
      for (const lang of [t, en] as const) {
        const failure = failureText(lang, command.getState(), model.document.getSnapshot(), true);
        expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
        expect(failure?.details).toContainEqual({ kind: "code", text: refusal.message, copyOnly: true });
      }
      expect(await command.confirm()).toBe(false);
      expect(store.getSnapshot()).toBe(before);
      command.cancel();
    });
  }
});
