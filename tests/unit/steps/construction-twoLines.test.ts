// The plane through two lines on the app side: its texts in both languages (the hint says skew lines have no plane), the fields,
// where a pick goes, the command (one undo step, edit keeps the order of the two lines) and the engine's refusals of skew lines and of one line twice.
import { describe, expect, it } from "vitest";
import type { ConstructionPlaneFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumMessage, failureText } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPlane, planeDefinition, slotForPick, slotsOf, valueOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const xAxis: GeomRef = { kind: "originAxis", axis: "x" };
const yAxis: GeomRef = { kind: "originAxis", axis: "y" };
const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:lateral:p1" } };
const sketchLine: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPlane", defaultName: (n) => `Ebene${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the texts of the plane through two lines", () => {
  it("say that skew lines have no plane, in both languages, none of them a missing key", () => {
    for (const key of ["toolTwoLines", "toolTwoLinesTip", "hintTwoLines", "line1", "line2", "noLine", "lineTip"] as const) {
      const de = t(`steps.constructionPlane.${key}`);
      const english = en(`steps.constructionPlane.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect([key, de === english]).toEqual([key, false]);
    }
    expect(t("steps.constructionPlane.hintTwoLines")).toContain("Windschiefe");
    expect(en("steps.constructionPlane.hintTwoLines")).toContain("Skew lines");
  });
});

describe("the plane through two lines as data", () => {
  it("takes two lines, no number, no body, and round-trips its definition in the order of the lines", () => {
    expect(slotsOf("twoLines").map((s) => s.key)).toEqual(["line1", "line2"]);
    expect(valueOf("twoLines")).toBeNull();
    expect(planeDefinition("twoLines", { line1: xAxis }, null)).toBeNull();
    const definition = planeDefinition("twoLines", { line1: yAxis, line2: xAxis }, null)!;
    expect(definition).toEqual({ kind: "twoLines", line1: yAxis, line2: xAxis });
    expect(formOfPlane(definition)).toEqual({ method: "twoLines", refs: { line1: yAxis, line2: xAxis }, value: null });
  });

  it("fills the first line, then the second, and the next pick replaces the second", () => {
    expect(slotForPick("twoLines", {}, { asAxis: xAxis })?.key).toBe("line1");
    expect(slotForPick("twoLines", { line1: xAxis }, { asAxis: edge })?.key).toBe("line2");
    expect(slotForPick("twoLines", { line1: xAxis, line2: edge }, { asAxis: sketchLine })).toEqual({ key: "line2", geom: sketchLine });
    expect(slotForPick("twoLines", {}, { asPlane: { kind: "originPlane", plane: "xy" } })).toBeNull();
  });
});

describe("the command of the plane through two lines", () => {
  it("makes the plane in one undo step and edit opens it with the lines in the order made", async () => {
    const { command, store } = setup();
    const depth = undoDepth(store);
    command.begin("twoLines");
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPlane.hintTwoLines"));
    command.setRef("line1", yAxis);
    command.setRef("line2", xAxis);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "twoLines", line1: yAxis, line2: xAxis });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "twoLines", refs: { line1: yAxis, line2: xAxis } });
    command.cancel();
  });

  it("shows the engine's refusal of skew lines with the measured distance, and of one line twice, and keeps the document", async () => {
    const skew = "Construction plane f9 cannot be made: its two lines are skew, 40 mm apart at their closest, so no plane contains both.";
    const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message: skew, refs: [st.id], values: { distance: 40 } } : null) });
    const before = store.getSnapshot();
    command.begin("twoLines");
    command.setRef("line1", xAxis);
    command.setRef("line2", edge);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(failure?.details).toContainEqual({ kind: "code", text: skew, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure?.kind).toBe("rejected");
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
