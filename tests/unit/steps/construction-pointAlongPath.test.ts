// The construction point "along a path" on the app side: its texts in both languages, the path and the position as data (a share
// from 0 to 1 or a distance from the start, the flip written only when on), the command with a chain of curves in one undo step, the ranges
// refused before the engine is asked, and the engine's refusal of a position beyond the end of the path shown under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPoint, hasPath, pointDefinition, slotsOf, START_EXTRAS, valueOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const l1: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l1" };
const l2: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "l2" };
const edge: GeomRef = { kind: "bodyEdge", edge: { body: "b1", edge: "f2:end:l1" } };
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

describe("the texts of the point along a path", () => {
  it("say how the position is measured, in both languages, none of them a missing key", () => {
    for (const key of ["toolAlongPath", "toolAlongPathTip", "hintAlongPath", "path", "noPath", "pathTip", "position", "positionTip", "fraction", "fractionLabel", "flip", "flipTip", "fractionRange", "distanceRange"] as const) {
      const de = t(`steps.constructionPoint.${key}`);
      const english = en(`steps.constructionPoint.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
    }
    expect(t("steps.constructionPoint.positionTip")).toContain("Anfang");
    expect(en("steps.constructionPoint.positionTip")).toContain("start");
    expect(messageReserve(t, "pointAlongPath", true)).toEqual(
      expect.arrayContaining([t("steps.constructionPoint.hintAlongPath"), t("steps.constructionPoint.fractionRange"), t("steps.constructionPoint.distanceRange")]),
    );
  });
});

describe("the point along a path as data", () => {
  it("takes a path, a share that starts at 0.5 or a distance that starts at 10 mm, and writes the flip only when on", () => {
    expect(hasPath("pointAlongPath")).toBe(true);
    expect(slotsOf("pointAlongPath").map((s) => s.key)).toEqual(["path"]);
    expect(valueOf("pointAlongPath")).toMatchObject({ kind: "scalar", path: "position/fraction", start: { value: 0.5 } });
    expect(valueOf("pointAlongPath", "distance")).toMatchObject({ kind: "length", path: "position/distance", start: { value: 10, unit: "mm" } });
    expect(pointDefinition("pointAlongPath", { path: [] }, { value: 0.5 })).toBeNull();
    const share = pointDefinition("pointAlongPath", { path: [l1, l2] }, { value: 0.25 })!;
    expect(share).toEqual({ kind: "alongPath", path: [l1, l2], position: { mode: "fraction", fraction: { value: 0.25 } } });
    expect(formOfPoint(share)).toMatchObject({ method: "pointAlongPath", refs: { path: [l1, l2] }, value: { value: 0.25 }, extras: { position: "fraction", flip: false } });
    const distance = pointDefinition("pointAlongPath", { path: [edge] }, { value: 12, unit: "mm" }, { ...START_EXTRAS, position: "distance", flip: true })!;
    expect(distance).toEqual({ kind: "alongPath", path: [edge], position: { mode: "distance", distance: { value: 12, unit: "mm" } }, flip: true });
    expect(formOfPoint(distance)).toMatchObject({ extras: { position: "distance", flip: true } });
  });
});

describe("the command of the point along a path", () => {
  it("lists the path, the kind of position, the number and the flip, and makes the point at the typed share in one undo step", async () => {
    const { command, store, model } = setup();
    const depth = undoDepth(store);
    command.begin("pointAlongPath");
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPoint.hintAlongPath"));
    command.setPath([l1, l2]);
    const fields = datumFields(t, command.getState(), datumWords(t, model.document.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["path", "position", "fraction", "flip"]);
    command.setText("0,25");
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "alongPath", path: [l1, l2], position: { mode: "fraction", fraction: { value: 0.25 } } });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "pointAlongPath", text: "0,25", refs: { path: [l1, l2] } });
    command.cancel();
  });

  it("makes the point at a distance from the end when the path is flipped", async () => {
    const { command, store } = setup();
    command.begin("pointAlongPath");
    command.setPath([edge]);
    command.setPosition("distance");
    command.setFlip(true);
    command.setText("2");
    await settle();
    expect(await command.confirm()).toBe(true);
    expect((store.getSnapshot().timeline.at(-1) as ConstructionPointFeature).definition).toEqual({
      kind: "alongPath",
      path: [edge],
      position: { mode: "distance", distance: { value: 2, unit: "mm" } },
      flip: true,
    });
  });

  it("refuses a share outside 0 to 1 and a negative distance before the engine is asked, in both languages", async () => {
    const { command } = setup();
    command.begin("pointAlongPath");
    command.setPath([l1]);
    command.setText("1,2");
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPoint.fractionRange"), problem: true });
    command.setText("-0,1");
    expect(datumMessage(en, command.getState(), false)).toEqual({ text: en("steps.constructionPoint.fractionRange"), problem: true });
    command.setPosition("distance");
    command.setText("-1");
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(en, command.getState(), false)).toEqual({ text: en("steps.constructionPoint.distanceRange"), problem: true });
    command.cancel();
  });

  for (const refusal of [
    {
      name: "a share off the path",
      message: "Construction point f9 cannot be made: its position, a share of 1.2 of the path, lies off the path (a share goes from 0 to 1).",
      values: { fraction: 1.2, length: 60 } as Record<string, number>,
    },
    {
      name: "a distance beyond the end of the path",
      message: "Construction point f9 cannot be made: its position, 61 mm from the start, lies off the path, which is 60 mm long.",
      values: { distance: 61, length: 60 } as Record<string, number>,
    },
  ]) {
    it(`shows the engine's refusal for ${refusal.name} under the dialog and keeps the document`, async () => {
      const problem = (id: string): Problem => ({ code: "datum_degenerate", message: refusal.message, refs: [id], values: refusal.values });
      const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPoint" ? problem(st.id) : null) });
      const before = store.getSnapshot();
      command.begin("pointAlongPath");
      command.setPath([l1]);
      command.setPosition("distance");
      command.setText("61");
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
