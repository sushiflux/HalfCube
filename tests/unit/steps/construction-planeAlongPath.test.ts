// The plane along a path on the app side: its texts in both languages, the path and the position as data (a share from 0 to 1 or
// a distance from the start, the flip), the command with a chain of curves, and the engine's refusal of a position beyond the end of the path.
import { describe, expect, it } from "vitest";
import type { ConstructionPlaneFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumMessage, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPlane, hasPath, planeDefinition, slotsOf, START_EXTRAS, valueOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const l2: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l2" };
const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPlane", defaultName: (n) => `Ebene${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the texts of the plane along a path", () => {
  it("say how the position is measured, in both languages, none of them a missing key", () => {
    for (const key of ["toolAlongPath", "toolAlongPathTip", "hintAlongPath", "path", "noPath", "pathTip", "position", "positionTip", "fraction", "fractionLabel", "flip", "flipTip", "fractionRange", "distanceRange"] as const) {
      const de = t(`steps.constructionPlane.${key}`);
      const english = en(`steps.constructionPlane.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
    }
    expect(t("steps.constructionPlane.positionTip")).toContain("Anfang");
    expect(en("steps.constructionPlane.positionTip")).toContain("start");
    // The room under the fields holds the hint and both ranges, so the dialog does not jump.
    expect(messageReserve(t, "planeAlongPath", true)).toEqual(expect.arrayContaining([t("steps.constructionPlane.hintAlongPath"), t("steps.constructionPlane.fractionRange"), t("steps.constructionPlane.distanceRange")]));
  });
});

describe("the plane along a path as data", () => {
  it("takes a path, a share that starts at 0.5 or a distance that starts at 10 mm, and writes the flip only when on", () => {
    expect(hasPath("planeAlongPath")).toBe(true);
    expect(slotsOf("planeAlongPath").map((s) => s.key)).toEqual(["path"]);
    expect(valueOf("planeAlongPath")).toMatchObject({ kind: "scalar", path: "position/fraction", start: { value: 0.5 } });
    expect(valueOf("planeAlongPath", "distance")).toMatchObject({ kind: "length", path: "position/distance", start: { value: 10, unit: "mm" } });
    expect(planeDefinition("planeAlongPath", { path: [] }, { value: 0.5 })).toBeNull();
    const share = planeDefinition("planeAlongPath", { path: [l1, l2] }, { value: 0.25 })!;
    expect(share).toEqual({ kind: "alongPath", path: [l1, l2], position: { mode: "fraction", fraction: { value: 0.25 } } });
    expect(formOfPlane(share)).toMatchObject({ method: "planeAlongPath", refs: { path: [l1, l2] }, value: { value: 0.25 }, extras: { position: "fraction", flip: false } });
    const distance = planeDefinition("planeAlongPath", { path: [edge] }, { value: 12, unit: "mm" }, { ...START_EXTRAS, position: "distance", flip: true })!;
    expect(distance).toEqual({ kind: "alongPath", path: [edge], position: { mode: "distance", distance: { value: 12, unit: "mm" } }, flip: true });
  });
});

describe("the command of the plane along a path", () => {
  it("makes the plane at the typed share in one undo step and edit opens it with the whole path", async () => {
    const { command, store } = setup();
    const depth = undoDepth(store);
    command.begin("planeAlongPath");
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPlane.hintAlongPath"));
    command.setPath([l1, l2]);
    command.setText("0,25");
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "alongPath", path: [l1, l2], position: { mode: "fraction", fraction: { value: 0.25 } } });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "planeAlongPath", text: "0,25", refs: { path: [l1, l2] } });
    command.cancel();
  });

  it("refuses a share outside 0 to 1 before the engine is asked, and a negative distance", async () => {
    const { command } = setup();
    command.begin("planeAlongPath");
    command.setPath([l1]);
    command.setText("1,2");
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPlane.fractionRange"), problem: true });
    command.setPosition("distance");
    command.setText("-1");
    expect(datumMessage(en, command.getState(), false)).toEqual({ text: en("steps.constructionPlane.distanceRange"), problem: true });
    command.cancel();
  });

  it("shows the engine's refusal of a position beyond the end of the path under the dialog and keeps the document", async () => {
    const message = "Construction plane f9 cannot be made: its position 61 mm is not on the path, which is 60 mm long.";
    const { command, store, model } = setup({
      stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message, refs: [st.id], values: { distance: 61, length: 60 } } : null),
    });
    const before = store.getSnapshot();
    command.begin("planeAlongPath");
    command.setPath([l1]);
    command.setPosition("distance");
    command.setText("61");
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
