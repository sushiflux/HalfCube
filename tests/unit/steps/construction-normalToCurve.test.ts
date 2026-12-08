// The plane perpendicular to a curve on the app side: its texts in both languages (the hint says what happens beyond the end of
// the curve), where a pick goes, the command, the engine's refusal of a point at the centre of a circle, and the warning of a point beyond the end of
// the curve (datum_point_beyond_curve): the step still builds, OK works, the warning has its words in both languages.
import { describe, expect, it } from "vitest";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import type { ConstructionPlaneFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { problemText } from "../../../app/src/model/index.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumMessage, datumWarning, failureText } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPlane, planeDefinition, slotForPick, slotsOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p3" } };
const origin: GeomRef = { kind: "originPoint" };
const settle = () => new Promise((r) => setTimeout(r, 0));

const beyond: Problem = {
  code: "datum_point_beyond_curve",
  message: "Construction plane f9: its point lies beyond the end of the curve (36 mm from it), where the curve has no perpendicular through the point.",
  refs: ["f9"],
  values: { distance: 36 },
};

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPlane", defaultName: (n) => `Ebene${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the texts of the plane perpendicular to a curve", () => {
  it("say what happens beyond the end of the curve, in both languages, none of them a missing key", () => {
    for (const key of ["toolNormalToCurve", "toolNormalToCurveTip", "hintNormalToCurve", "curveTip", "noCurve"] as const) {
      const de = t(`steps.constructionPlane.${key}`);
      const english = en(`steps.constructionPlane.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect([key, de === english]).toEqual([key, false]);
    }
    expect(t("steps.constructionPlane.hintNormalToCurve")).toContain("Endpunkt");
    expect(en("steps.constructionPlane.hintNormalToCurve")).toContain("end point");
  });

  it("have words for the warning of a point beyond the end of the curve, which name no placeholder and differ between the languages", () => {
    const de = problemText(t, beyond, (id) => id, { decimalComma: true });
    const english = problemText(en, beyond, (id) => id, { decimalComma: false });
    for (const text of [de, english]) expect([text.includes("model.problem"), text.includes("{")]).toEqual([false, false]);
    expect(de).toContain("hinter dem Ende der Kurve");
    expect(english).toContain("beyond the end of the curve");
    expect(de).not.toBe(english);
  });
});

describe("the plane perpendicular to a curve as data", () => {
  it("takes a curve and a point and round-trips its definition", () => {
    expect(slotsOf("normalToCurve").map((s) => s.key)).toEqual(["curve", "point"]);
    expect(planeDefinition("normalToCurve", { curve: edge }, null)).toBeNull();
    const definition = planeDefinition("normalToCurve", { curve: edge, point: corner }, null)!;
    expect(definition).toEqual({ kind: "normalToCurve", curve: edge, point: corner });
    expect(formOfPlane(definition)).toEqual({ method: "normalToCurve", refs: { curve: edge, point: corner }, value: null });
  });

  it("sends an edge to the curve first and a circular edge to the point once the curve is chosen", () => {
    expect(slotForPick("normalToCurve", {}, { asCurve: edge })).toEqual({ key: "curve", geom: edge });
    expect(slotForPick("normalToCurve", {}, { asPoint: corner })).toEqual({ key: "point", geom: corner });
    expect(slotForPick("normalToCurve", { curve: edge }, { asCurve: edge, asPoint: edge })).toEqual({ key: "point", geom: edge });
  });
});

describe("the command of the plane perpendicular to a curve", () => {
  it("makes the plane in one undo step and edit opens it", async () => {
    const { command, store } = setup();
    const depth = undoDepth(store);
    command.begin("normalToCurve");
    command.setRef("curve", edge);
    command.setRef("point", corner);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "normalToCurve", curve: edge, point: corner });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "normalToCurve", refs: { curve: edge, point: corner } });
    command.cancel();
  });

  it("lets OK work when the engine warns of a point beyond the curve's end: the plane is made, the warning is no refusal", async () => {
    const { command, store, model } = setup({ stepExtra: (st) => (st.type === "constructionPlane" ? { state: "warning", problem: { ...beyond, refs: [st.id] } } : null) });
    command.begin("normalToCurve");
    command.setRef("curve", edge);
    command.setRef("point", corner);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(failureText(t, command.getState(), model.document.getSnapshot(), true)).toBeNull();
    expect(await command.confirm()).toBe(true);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature).definition).toMatchObject({ kind: "normalToCurve" });
  });

  it("shows the warning as a notice under the dialog, in both languages, and says it only while the step built with it", async () => {
    const { command, model } = setup({ stepExtra: (st) => (st.type === "constructionPlane" ? { state: "warning", problem: { ...beyond, refs: [st.id] } } : null) });
    command.begin("normalToCurve");
    command.setRef("curve", edge);
    expect(datumWarning(t, command.getState(), model.document.getSnapshot(), true)).toBeNull();
    command.setRef("point", corner);
    await settle();
    const doc = model.document.getSnapshot();
    expect(datumWarning(t, command.getState(), doc, true)).toBe(problemText(t, beyond, (id) => id, { settings: doc.settings, decimalComma: true }));
    expect(datumWarning(t, command.getState(), doc, true)).toContain("36 mm hinter dem Ende der Kurve");
    expect(datumWarning(en, command.getState(), doc, false)).toContain("36 mm beyond the end of the curve");
    // The line under the fields still says the plane is computed, and OK works.
    expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPlane.ready"), problem: false });
    expect(canConfirm(command.getState())).toBe(true);
    command.setRef("point", null);
    expect(datumWarning(t, command.getState(), doc, true)).toBeNull();
    command.cancel();
  });

  it("says the exact reason of a point at the centre of a circle, in both languages", async () => {
    const message = "Construction plane f9 cannot be made: its point has no single nearest point on the curve.";
    const { command, model } = setup({ stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message, refs: [st.id], reason: "point_at_curve_centre" } : null) });
    command.begin("normalToCurve");
    command.setRef("curve", edge);
    command.setRef("point", origin);
    await settle();
    const doc = model.document.getSnapshot();
    expect(failureText(t, command.getState(), doc, true)?.reason).toBe(t("model.problem.datum_degenerate_point_at_curve_centre"));
    expect(failureText(en, command.getState(), doc, false)?.reason).toBe(en("model.problem.datum_degenerate_point_at_curve_centre"));
    expect(failureText(t, command.getState(), doc, true)?.reason).toContain("Mitte eines Kreises");
    command.cancel();
  });

  it("shows the engine's refusal of a point at the centre of a circle under the dialog and keeps the document", async () => {
    const message = "Construction plane f9 cannot be made: its point has no single nearest point on the curve.";
    const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message, refs: [st.id] } : null) });
    const before = store.getSnapshot();
    command.begin("normalToCurve");
    command.setRef("curve", edge);
    command.setRef("point", origin);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
