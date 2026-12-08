// The tangent plane on the app side: its texts in both languages, the fields of the dialog, where a pick goes, the command
// (one undo step at OK, edit opens it again) and the engine's refusal of a point without a single foot under the dialog.
import { describe, expect, it } from "vitest";
import type { ConstructionPlaneFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumMessage, failureText, methodTitle } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPlane, needsBody, planeDefinition, slotForPick, slotsOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const top: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
const cylinder: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p1" } };
const origin: GeomRef = { kind: "originPoint" };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPlane", defaultName: (n) => `Ebene${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the texts of the tangent plane", () => {
  it("name the tool and say where the plane touches, in both languages, none of them a missing key", () => {
    for (const key of ["toolTangent", "toolTangentTip", "hintTangent", "noBodyFace", "faceTip"] as const) {
      const de = t(`steps.constructionPlane.${key}`);
      const english = en(`steps.constructionPlane.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect([key, de === english]).toEqual([key, false]);
    }
    expect(t("steps.constructionPlane.hintTangent")).toContain("Lot");
    expect(en("steps.constructionPlane.hintTangent")).toContain("perpendicular");
    expect(methodTitle(t, "tangent")).toBe(t("steps.constructionPlane.toolTangent"));
    expect(methodTitle(en, "tangent")).toBe(en("steps.constructionPlane.toolTangent"));
  });
});

describe("the tangent plane as data", () => {
  it("needs a face and a point, only a body's face to start with, and round-trips its definition", () => {
    expect(slotsOf("tangent").map((s) => s.key)).toEqual(["face", "point"]);
    expect(needsBody("tangent")).toBe(true);
    expect(planeDefinition("tangent", { face: cylinder }, null)).toBeNull();
    const definition = planeDefinition("tangent", { face: cylinder, point: origin }, null)!;
    expect(definition).toEqual({ kind: "tangent", face: { body: "b1", face: "f4:side:c1" }, point: origin });
    expect(formOfPlane(definition)).toEqual({ method: "tangent", refs: { face: cylinder, point: origin }, value: null });
  });

  it("sends a face of any surface to the face, a corner to the point, and a plane that is no face nowhere", () => {
    expect(slotForPick("tangent", {}, { asFace: { geom: cylinder, surface: "cylinder" } })).toEqual({ key: "face", geom: cylinder });
    expect(slotForPick("tangent", {}, { asFace: { geom: top, surface: "bspline" } })).toEqual({ key: "face", geom: top });
    expect(slotForPick("tangent", { face: cylinder }, { asPoint: corner })).toEqual({ key: "point", geom: corner });
    expect(slotForPick("tangent", {}, { asPlane: { kind: "originPlane", plane: "xy" } })).toBeNull();
  });
});

describe("the command of the tangent plane", () => {
  it("makes the plane in one undo step and edit opens it with its face and point", async () => {
    const { command, store } = setup();
    const depth = undoDepth(store);
    command.begin("tangent");
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPlane.hintTangent"));
    command.setRef("face", cylinder);
    command.setRef("point", corner);
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionPlane.ready"));
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made).toMatchObject({ type: "constructionPlane", definition: { kind: "tangent", face: { body: "b1", face: "f4:side:c1" }, point: corner } });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "tangent", refs: { face: cylinder, point: corner } });
    command.cancel();
  });

  it("keeps OK back until both are chosen, and changes nothing on Cancel", async () => {
    const { command, store } = setup();
    const before = store.getSnapshot();
    command.begin("tangent");
    command.setRef("face", top);
    expect(canConfirm(command.getState())).toBe(false);
    command.cancel();
    expect(store.getSnapshot()).toBe(before);
    expect(command.getState().phase).toBe("idle");
  });

  it("shows the engine's refusal of a point without a foot under the dialog and keeps the document", async () => {
    const message = "Construction plane f9 cannot be made: its point has no perpendicular foot on the face.";
    const { command, store, model } = setup({ stepProblem: (st) => (st.type === "constructionPlane" ? { code: "datum_degenerate", message, refs: [st.id] } : null) });
    const before = store.getSnapshot();
    command.begin("tangent");
    command.setRef("face", cylinder);
    command.setRef("point", origin);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(failure?.headline).toBe(t("steps.constructionPlane.failedTitle"));
    expect(failure?.details).toContainEqual({ kind: "code", text: message, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
