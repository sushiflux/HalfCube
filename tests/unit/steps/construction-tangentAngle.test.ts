// The tangent plane at an angle on the app side: its texts in both languages, the faces it takes (a cylinder or a cone only),
// the angle (90° to start, any number of degrees), the command and the engine's refusals (a face that is neither, a reference plane upright on the axis).
import { describe, expect, it } from "vitest";
import type { ConstructionPlaneFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumMessage, failureText } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { formOfPlane, needsBody, planeDefinition, slotForPick, slotsOf, START_ANGLE, valueOf } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const xz: GeomRef = { kind: "originPlane", plane: "xz" };
const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const cylinder: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
const top: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionPlane", defaultName: (n) => `Ebene${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

describe("the texts of the tangent plane at an angle", () => {
  it("say which faces it takes and what the angle is counted from, in both languages, none of them a missing key", () => {
    for (const key of ["toolTangentAngle", "toolTangentAngleTip", "hintTangentAngle", "faceRoundTip", "angleLabel"] as const) {
      const de = t(`steps.constructionPlane.${key}`);
      const english = en(`steps.constructionPlane.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
    }
    expect(t("steps.constructionPlane.hintTangentAngle")).toContain("Zylinder oder Kegel");
    expect(t("steps.constructionPlane.hintTangentAngle")).toContain("Normalen");
    expect(en("steps.constructionPlane.hintTangentAngle")).toContain("cylinder or cone");
    expect(en("steps.constructionPlane.hintTangentAngle")).toContain("normal");
  });
});

describe("the tangent plane at an angle as data", () => {
  it("takes a face, a plane and an angle that starts at 90°, and round-trips its definition", () => {
    expect(slotsOf("tangentAngle").map((s) => s.key)).toEqual(["face", "plane"]);
    expect(needsBody("tangentAngle")).toBe(true);
    expect(valueOf("tangentAngle")).toMatchObject({ kind: "angle", path: "angle", start: START_ANGLE });
    expect(planeDefinition("tangentAngle", { face: cylinder, plane: xz }, null)).toBeNull();
    const definition = planeDefinition("tangentAngle", { face: cylinder, plane: xz }, { value: -30, unit: "deg" })!;
    expect(definition).toEqual({ kind: "tangentAngle", face: { body: "b1", face: "f4:side:c1" }, plane: xz, angle: { value: -30, unit: "deg" } });
    expect(formOfPlane(definition)).toEqual({ method: "tangentAngle", refs: { face: cylinder, plane: xz }, value: { value: -30, unit: "deg" } });
  });

  it("sends only a cylinder or a cone to the face, and a flat face as the plane the angle is counted from", () => {
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: cylinder, surface: "cylinder" } })).toEqual({ key: "face", geom: cylinder });
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: cylinder, surface: "cone" } })?.key).toBe("face");
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: cylinder, surface: "torus" } })).toBeNull();
    expect(slotForPick("tangentAngle", {}, { asFace: { geom: top, surface: "plane" }, asPlane: top })).toEqual({ key: "plane", geom: top });
    expect(slotForPick("tangentAngle", { face: cylinder }, { asPlane: xz })).toEqual({ key: "plane", geom: xz });
  });
});

describe("the command of the tangent plane at an angle", () => {
  it("makes the plane with the typed angle in one undo step, and edit opens it with that angle", async () => {
    const { command, store } = setup();
    const depth = undoDepth(store);
    command.begin("tangentAngle");
    expect(command.getState().text).toBe("90");
    command.setRef("face", cylinder);
    command.setRef("plane", xz);
    command.setText("-30");
    await settle();
    expect(canConfirm(command.getState())).toBe(true);
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionPlaneFeature;
    expect(made.definition).toEqual({ kind: "tangentAngle", face: { body: "b1", face: "f4:side:c1" }, plane: xz, angle: { value: -30, unit: "deg" } });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "tangentAngle", text: "-30", refs: { face: cylinder, plane: xz } });
    command.cancel();
  });

  it("holds OK back while the angle does not read, and says why", async () => {
    const { command } = setup();
    command.begin("tangentAngle");
    command.setRef("face", cylinder);
    command.setRef("plane", xz);
    command.setText("abc");
    await settle();
    const state = command.getState();
    expect(canConfirm(state)).toBe(false);
    expect(datumMessage(t, state, true).problem).toBe(true);
    command.cancel();
  });

  it("shows the engine's two refusals under the dialog and keeps the document: a face that is neither cylinder nor cone, a reference plane upright on the axis", async () => {
    const unsuitable = "Construction plane f9: the face f2:end of body b1 is neither a cylinder nor a cone, so no plane touches it along a straight line.";
    const upright = "Construction plane f9 cannot be made: the axis of its face stands upright on the reference plane (90 deg out of it).";
    let answer: "unsuitable" | "upright" = "unsuitable";
    const { command, store, model } = setup({
      stepProblem: (st) =>
        st.type === "constructionPlane"
          ? answer === "unsuitable"
            ? { code: "reference_unsuitable", message: unsuitable, refs: ["b1", "f2:end"] }
            : { code: "datum_degenerate", message: upright, refs: [st.id], values: { angle: 90 } }
          : null,
    });
    const before = store.getSnapshot();
    command.begin("tangentAngle");
    command.setRef("face", top);
    command.setRef("plane", xz);
    await settle();
    expect(failureText(t, command.getState(), model.document.getSnapshot(), true)?.code).toBe("HC-CONSTRUCT-REFERENCE_UNSUITABLE");
    expect(await command.confirm()).toBe(false);
    command.cancel();

    answer = "upright";
    command.begin("tangentAngle");
    command.setRef("face", cylinder);
    command.setRef("plane", xy);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(failure?.details).toContainEqual({ kind: "code", text: upright, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });
});
