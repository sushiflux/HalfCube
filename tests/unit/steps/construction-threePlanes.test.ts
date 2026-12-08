// The construction point "through three planes" on the app side: its texts in both languages, the three planes as data
// (in the order they were chosen), the click that replaces the last plane once all three are chosen, the command in one undo step, and the engine's
// refusal of planes that meet in no single point shown under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPoint, hasWhich, pointDefinition, slotForPick, slotsOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const xz: GeomRef = { kind: "originPlane", plane: "xz" };
const yz: GeomRef = { kind: "originPlane", plane: "yz" };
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

describe("the texts of the point through three planes", () => {
  it("name the three planes and what to click, in both languages, none of them a missing key", () => {
    for (const key of ["toolThreePlanes", "toolThreePlanesTip", "plane1", "plane2", "plane3", "noPlane", "planeTip", "hintThreePlanes"] as const) {
      const de = t(`steps.constructionPoint.${key}`);
      const english = en(`steps.constructionPoint.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect(de).not.toBe(english);
    }
    expect(t("steps.constructionPoint.hintThreePlanes")).toContain("drei Ebenen");
    expect(en("steps.constructionPoint.hintThreePlanes")).toContain("three planes");
    expect(messageReserve(t, "threePlanes", true)).toContain(t("steps.constructionPoint.hintThreePlanes"));
  });
});

describe("the point through three planes as data", () => {
  it("needs all three planes, keeps them in the order chosen and has no crossing number", () => {
    expect(slotsOf("threePlanes").map((s) => s.key)).toEqual(["plane1", "plane2", "plane3"]);
    expect(hasWhich("threePlanes")).toBe(false);
    expect(pointDefinition("threePlanes", { plane1: xy, plane2: xz })).toBeNull();
    expect(pointDefinition("threePlanes", { plane1: xy, plane2: xz, plane3: yz })).toEqual({ kind: "threePlanes", planes: [xy, xz, yz] });
    expect(pointDefinition("threePlanes", { plane1: yz, plane2: top, plane3: xy })).toEqual({ kind: "threePlanes", planes: [yz, top, xy] });
    expect(formOfPoint({ kind: "threePlanes", planes: [xy, xz, yz] })).toEqual({ method: "threePlanes", refs: { plane1: xy, plane2: xz, plane3: yz }, value: null });
  });

  it("does not open a step with another number of planes, which the document check refuses anyway", () => {
    expect(formOfPoint({ kind: "threePlanes", planes: [xy, xz] })).toBeNull();
    expect(formOfPoint({ kind: "threePlanes", planes: [xy, xz, yz, top] })).toBeNull();
  });

  it("fills the empty plane first and replaces the last one when all three are chosen", () => {
    expect(slotForPick("threePlanes", {}, { asPlane: xy })?.key).toBe("plane1");
    expect(slotForPick("threePlanes", { plane1: xy }, { asPlane: xz })?.key).toBe("plane2");
    expect(slotForPick("threePlanes", { plane1: xy, plane2: xz }, { asPlane: yz })?.key).toBe("plane3");
    expect(slotForPick("threePlanes", { plane1: xy, plane2: xz, plane3: yz }, { asPlane: top })?.key).toBe("plane3");
    expect(slotForPick("threePlanes", {}, { asCurve: { kind: "sketchCurve", sketch: "f1", curve: "l1" } })).toBeNull();
  });
});

describe("the command of the point through three planes", () => {
  it("lists three plane fields, waits for the third, and makes the point in one undo step that edit reopens", async () => {
    const { command, store, model } = setup();
    const depth = undoDepth(store);
    command.begin("threePlanes");
    expect(datumFields(t, command.getState(), datumWords(t, model.document.getSnapshot()), noActions).map((f) => f.id)).toEqual(["plane1", "plane2", "plane3"]);
    command.setRef("plane1", xy);
    command.setRef("plane2", xz);
    await settle();
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPoint.hintThreePlanes"), problem: false });
    command.setRef("plane3", yz);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "threePlanes", planes: [xy, xz, yz] });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "threePlanes", refs: { plane1: xy, plane2: xz, plane3: yz } });
    command.cancel();
  });

  for (const [name, message] of [
    ["two parallel planes", "Construction point f9 cannot be made: two of its three planes are parallel (or lie in one place), so the three planes meet in no single point."],
    ["three planes around one line", "Construction point f9 cannot be made: its three planes all run parallel to one line, so they meet in no single point."],
  ] as const) {
    it(`shows the engine's refusal for ${name} under the dialog and keeps the document`, async () => {
      const problem = (id: string): Problem => ({ code: "datum_degenerate", message, refs: [id], values: { determinant: 0 } });
      const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPoint" ? problem(st.id) : null) });
      const before = store.getSnapshot();
      command.begin("threePlanes");
      command.setRef("plane1", xy);
      command.setRef("plane2", xy);
      command.setRef("plane3", yz);
      await settle();
      for (const lang of [t, en] as const) {
        const failure = failureText(lang, command.getState(), model.document.getSnapshot(), true);
        expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
        expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
      }
      expect(await command.confirm()).toBe(false);
      expect(store.getSnapshot()).toBe(before);
      command.cancel();
    });
  }
});
