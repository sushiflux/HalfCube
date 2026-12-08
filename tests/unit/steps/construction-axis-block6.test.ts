// The two extended axes on the app side: the axis normal to a face (a face and a point) and the axis through two planes. Their texts
// in both languages (the refinements of this package: the direction, the refusal of parallel planes and of a point on the axis of a round face),
// the fields of the dialog, where a pick goes, the definition both ways and the command (one undo step at OK, the engine's refusal under the dialog).
import { describe, expect, it } from "vitest";
import type { ConstructionAxisFeature, GeomRef } from "../../../app/src/document/types.ts";
import { makeState } from "../../../app/src/i18n/core.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { canConfirm, datumFields, datumMessage, datumWords, failureText, messageReserve, methodTitle } from "../../../app/src/steps/construction-common/datum-dialog.ts";
import { axisDefinition, formOfAxis, needsBody, slotForPick, slotsOf, typeOfMethod } from "../../../app/src/steps/construction-common/methods.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, undoDepth, type FakeEngineOptions } from "../commands/helpers.ts";

const { t } = makeState("de");
const { t: en } = makeState("en");

const xy: GeomRef = { kind: "originPlane", plane: "xy" };
const yz: GeomRef = { kind: "originPlane", plane: "yz" };
const top: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f2:end" } };
const cylinder: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
const corner: GeomRef = { kind: "bodyVertex", vertex: { body: "b1", vertex: "f2:end:p1" } };
const origin: GeomRef = { kind: "originPoint" };
const settle = () => new Promise((r) => setTimeout(r, 0));

function axisSetup(options: FakeEngineOptions = {}) {
  const engine = fakeEngine(options);
  const model = new HalfCubeModelImpl(engine.link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const command = new DatumCommand(model, { type: "constructionAxis", defaultName: (n) => `Achse${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, command, store: model.document };
}

const noActions = {
  clear: () => undefined,
  clearPath: () => undefined,
  originPoint: () => undefined,
  setPosition: () => undefined,
  setFlip: () => undefined,
  setWhichText: () => undefined,
  number: { unit: "mm", unitName: "Millimeter", decimalComma: true, onText: () => undefined, names: null },
};

describe("the texts of the two axes", () => {
  it("tell the direction, in both languages, and tools and hints are no missing key", () => {
    expect(t("steps.constructionAxis.toolNormalToFaceTip")).toContain("aus dem Körper");
    expect(en("steps.constructionAxis.toolNormalToFaceTip")).toContain("out of the body");
    expect(t("steps.constructionAxis.hintNormalToFace")).toContain("aus dem Körper heraus");
    expect(en("steps.constructionAxis.hintNormalToFace")).toContain("out of the body");
    expect(t("steps.constructionAxis.toolTwoPlanesTip")).toContain("Reihenfolge");
    expect(en("steps.constructionAxis.toolTwoPlanesTip")).toContain("order");
    for (const key of ["toolNormalToFace", "toolNormalToFaceTip", "toolTwoPlanes", "toolTwoPlanesTip", "hintNormalToFace", "hintTwoPlanes", "faceAnyTip", "pointOneTip", "planeTip", "plane1", "plane2", "point"] as const) {
      const de = t(`steps.constructionAxis.${key}`);
      const english = en(`steps.constructionAxis.${key}`);
      expect([key, de.includes("steps."), english.includes("steps.")]).toEqual([key, false, false]);
      expect([key, de === english]).toEqual([key, false]);
    }
  });

  it("say before the click what has no result: parallel planes, and a point on the axis of a round face", () => {
    expect(t("steps.constructionAxis.hintTwoPlanes")).toContain("Parallele Ebenen haben keine Schnittgerade");
    expect(en("steps.constructionAxis.hintTwoPlanes")).toContain("Parallel planes have no line where they cross");
    expect(t("steps.constructionAxis.hintNormalToFace")).toContain("auf der Achse einer runden Fläche");
    expect(en("steps.constructionAxis.hintNormalToFace")).toContain("on the axis of a round face");
  });

  it("have a title and the hint first in the room under the fields", () => {
    for (const method of ["normalToFace", "twoPlanes"] as const) {
      expect(methodTitle(t, method)).toBe(t(method === "normalToFace" ? "steps.constructionAxis.toolNormalToFace" : "steps.constructionAxis.toolTwoPlanes"));
      expect(methodTitle(en, method)).not.toBe(methodTitle(t, method));
      const reserve = messageReserve(t, method, true);
      expect(reserve[0]).toBe(t(method === "normalToFace" ? "steps.constructionAxis.hintNormalToFace" : "steps.constructionAxis.hintTwoPlanes"));
      expect(reserve.some((text) => text.includes("steps."))).toBe(false);
    }
  });
});

describe("the fields and the references of the two axes", () => {
  it("list a field per reference with its own words, in the order of the dialog", () => {
    const { command, store } = axisSetup();
    command.begin("normalToFace");
    command.setRef("face", top);
    let fields = datumFields(t, command.getState(), datumWords(t, store.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["face", "point"]);
    expect(fields[0]).toMatchObject({ type: "pick", label: t("steps.constructionAxis.face"), tip: t("steps.constructionAxis.faceAnyTip") });
    expect(fields[1]).toMatchObject({ type: "pick", label: t("steps.constructionAxis.point"), emptyText: t("steps.constructionAxis.noPoint"), tip: t("steps.constructionAxis.pointOneTip") });
    fields = datumFields(en, command.getState(), datumWords(en, store.getSnapshot()), noActions);
    expect(fields[0]).toMatchObject({ label: en("steps.constructionAxis.face") });
    command.cancel();

    command.begin("twoPlanes");
    fields = datumFields(t, command.getState(), datumWords(t, store.getSnapshot()), noActions);
    expect(fields.map((f) => f.id)).toEqual(["plane1", "plane2"]);
    expect(fields.map((f) => f.label)).toEqual([t("steps.constructionAxis.plane1"), t("steps.constructionAxis.plane2")]);
    expect(fields[0]).toMatchObject({ emptyText: t("steps.constructionAxis.noPlane"), tip: t("steps.constructionAxis.planeTip") });
    command.cancel();
  });

  it("build the definition only when both references are there, and give the form back both ways", () => {
    expect(axisDefinition("normalToFace", { face: top })).toBeNull();
    expect(axisDefinition("normalToFace", { point: corner })).toBeNull();
    expect(axisDefinition("twoPlanes", { plane1: xy })).toBeNull();
    const normal = axisDefinition("normalToFace", { face: top, point: origin })!;
    expect(normal).toEqual({ kind: "normalToFace", face: { body: "b1", face: "f2:end" }, point: origin });
    expect(formOfAxis(normal)).toEqual({ method: "normalToFace", refs: { face: top, point: origin }, value: null });
    // The order of the planes is the direction of the axis: it is kept as chosen.
    expect(axisDefinition("twoPlanes", { plane1: yz, plane2: xy })).toEqual({ kind: "twoPlanes", plane1: yz, plane2: xy });
    expect(formOfAxis({ kind: "twoPlanes", plane1: yz, plane2: top })).toEqual({ method: "twoPlanes", refs: { plane1: yz, plane2: top }, value: null });
    expect(typeOfMethod("normalToFace")).toBe("constructionAxis");
    expect(typeOfMethod("twoPlanes")).toBe("constructionAxis");
    expect(slotsOf("normalToFace").map((s) => s.key)).toEqual(["face", "point"]);
    // Only the axis normal to a face needs a body; two planes can be origin planes.
    expect(needsBody("normalToFace")).toBe(true);
    expect(needsBody("twoPlanes")).toBe(false);
  });

  it("send a pick to the first empty plane, and the second plane replaces the second again; a round face is no plane", () => {
    expect(slotForPick("twoPlanes", {}, { asPlane: yz })).toEqual({ key: "plane1", geom: yz });
    expect(slotForPick("twoPlanes", { plane1: yz }, { asPlane: top })).toEqual({ key: "plane2", geom: top });
    expect(slotForPick("twoPlanes", { plane1: yz, plane2: top }, { asPlane: xy })).toEqual({ key: "plane2", geom: xy });
    expect(slotForPick("twoPlanes", {}, { asFace: { geom: cylinder, surface: "cylinder" } })).toBeNull();
    expect(slotForPick("twoPlanes", {}, { asPoint: corner })).toBeNull();
    // The axis normal to a face: any surface is the face, a plane alone is no point.
    expect(slotForPick("normalToFace", {}, { asFace: { geom: cylinder, surface: "cylinder" } })).toEqual({ key: "face", geom: cylinder });
    expect(slotForPick("normalToFace", { face: top }, { asPoint: corner })).toEqual({ key: "point", geom: corner });
    expect(slotForPick("normalToFace", { face: top }, { asPlane: xy })).toBeNull();
  });
});

describe("the commands of the two axes", () => {
  it("makes an axis through two planes in one undo step, and edit opens it with its planes in the order made", async () => {
    const { command, store } = axisSetup();
    const depth = undoDepth(store);
    command.begin("twoPlanes");
    expect(canConfirm(command.getState())).toBe(false);
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionAxis.hintTwoPlanes"));
    command.setRef("plane1", yz);
    command.setRef("plane2", top);
    await settle();
    expect(datumMessage(t, command.getState(), true).text).toBe(t("steps.constructionAxis.ready"));
    expect(await command.confirm()).toBe(true);
    expect(undoDepth(store) - depth).toBe(1);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionAxisFeature;
    expect(made).toMatchObject({ type: "constructionAxis", definition: { kind: "twoPlanes", plane1: yz, plane2: { kind: "bodyFace", face: { body: "b1", face: "f2:end" } } } });
    command.edit(made.id);
    expect(command.getState()).toMatchObject({ mode: "edit", method: "twoPlanes", refs: { plane1: yz, plane2: top } });
    command.cancel();
  });

  it("shows the engine's refusal of parallel planes and of a point without a foot under the dialog, and keeps the document", async () => {
    const parallel = "Construction axis f9 cannot be made: its two planes are parallel, 5 mm apart, so they have no line where they cross.";
    const { command, store, model } = axisSetup({ stepProblem: (st) => (st.type === "constructionAxis" ? { code: "datum_degenerate", message: parallel, refs: [st.id], values: { distance: 5 } } : null) });
    const before = store.getSnapshot();
    command.begin("twoPlanes");
    command.setRef("plane1", xy);
    command.setRef("plane2", xy);
    await settle();
    const failure = failureText(t, command.getState(), model.document.getSnapshot(), true);
    expect(failure?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    // The engine's own sentence, with the measured distance, stays in the details to copy.
    expect(failure?.details).toContainEqual({ kind: "code", text: parallel, copyOnly: true });
    expect(await command.confirm()).toBe(false);
    expect(command.getState().failure?.kind).toBe("rejected");
    expect(store.getSnapshot()).toBe(before);
    command.cancel();

    command.begin("normalToFace");
    command.setRef("face", cylinder);
    command.setRef("point", corner);
    await settle();
    expect(failureText(t, command.getState(), model.document.getSnapshot(), true)?.code).toBe("HC-CONSTRUCT-DATUM_DEGENERATE");
    expect(await command.confirm()).toBe(false);
    expect(store.getSnapshot()).toBe(before);
    command.cancel();
  });

  it("makes an axis normal to a face from a face and a point", async () => {
    const { command, store } = axisSetup();
    command.begin("normalToFace");
    command.setRef("face", top);
    command.setRef("point", origin);
    await settle();
    expect(await command.confirm()).toBe(true);
    const made = store.getSnapshot().timeline.at(-1) as ConstructionAxisFeature;
    expect(made.definition).toEqual({ kind: "normalToFace", face: { body: "b1", face: "f2:end" }, point: origin });
  });
});
