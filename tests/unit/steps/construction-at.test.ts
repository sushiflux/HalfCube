// The construction point "in the centre" (way `at`) on the app side: its texts in both languages, the one reference as data
// (a corner, a point, a circle or a round face are all stored as the geometry reference they are), the command in one undo step and the engine's
// refusal of a face that has no centre, shown with its code under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPointFeature, GeomRef } from "../../../app/src/document/types.ts";
import type { Problem } from "../../../app/src/engine/generated/protocol.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPoint, pointDefinition, slotForPick, slotsOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p1" } };
const circle: GeomRef = { kind: "sketchCurve", sketch: "f1", curve: "c1" };
const roundFace: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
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

describe("the texts of the point in the centre", () => {
  it("say what the point is and what to click, in both languages, none of them a missing key", () => {
    for (const key of ["toolAt", "toolAtTip", "point", "noPoint", "pointTip", "hintAt", "wrongRef"] as const) {
      const de = t(`steps.constructionPoint.${key}`);
      const english = en(`steps.constructionPoint.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect(de).not.toBe(english);
    }
    expect(t("steps.constructionPoint.hintAt")).toContain("Mitte");
    expect(en("steps.constructionPoint.hintAt")).toContain("centre");
    expect(messageReserve(t, "at", true)).toContain(t("steps.constructionPoint.hintAt"));
  });
});

describe("the point in the centre as data", () => {
  it("takes one reference of any kind a point or centre can be, and stores it as it is", () => {
    expect(slotsOf("at").map((s) => s.key)).toEqual(["point"]);
    for (const ref of [corner, circle, roundFace, { kind: "originPoint" } as GeomRef]) {
      const definition = pointDefinition("at", { point: ref });
      expect(definition).toEqual({ kind: "at", point: ref });
      expect(formOfPoint(definition!)).toEqual({ method: "at", refs: { point: ref }, value: null });
    }
    expect(pointDefinition("at", {})).toBeNull();
  });

  it("puts a click on a point, a circle or a round face into the one slot, and a plane into none", () => {
    expect(slotForPick("at", {}, { asPoint: corner })).toEqual({ key: "point", geom: corner });
    expect(slotForPick("at", { point: corner }, { asPoint: circle })).toEqual({ key: "point", geom: circle });
    expect(slotForPick("at", {}, { asPlane: { kind: "originPlane", plane: "xy" } })).toBeNull();
  });
});

describe("the command of the point in the centre", () => {
  it("shows one pick field, asks for the point, and makes the point in one undo step that edit reopens", async () => {
    const { command, store, model } = setup();
    const depth = undoDepth(store);
    command.begin("at");
    expect(datumMessage(t, command.getState(), true)).toEqual({ text: t("steps.constructionPoint.hintAt"), problem: false });
    expect(datumFields(t, command.getState(), datumWords(t, model.document.getSnapshot()), noActions).map((f) => f.id)).toEqual(["point"]);
    expect(canConfirm(command.getState())).toBe(false);
    command.setRef("point", corner);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPointFeature;
    expect(made.definition).toEqual({ kind: "at", point: corner });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "at", refs: { point: corner } });
    command.cancel();
  });

  it("shows the engine's refusal of a face without a centre under the dialog and keeps the document", async () => {
    const message = "Construction point f9 cannot be made: its point is a plane face, which has no centre.";
    const problem = (id: string): Problem => ({ code: "reference_unsuitable", message, refs: [id] });
    const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPoint" ? problem(st.id) : null) });
    const before = store.getSnapshot();
    command.begin("at");
    command.setRef("point", roundFace);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-REFERENCE_UNSUITABLE");
    expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
    expect(failure?.reason).toContain("Wähle den Bezug neu");
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
