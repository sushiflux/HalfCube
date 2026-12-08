// The direction of the axis of a round face belongs to the name of the face in the engine (AxisThroughFaceDefinition), so the steps that count
// along or around it store the face alone: nothing is read from the shown model, which can be that of a later step while an older one is edited.
import { describe, expect, it, vi } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, GeomRef, HalfCubeDocument } from "../../../app/src/document/types.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { DatumCommand } from "../../../app/src/steps/construction-common/datum-command.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult } from "../commands/helpers.ts";

const cylinder: GeomRef = { kind: "bodyFace", face: { body: "b1", face: "f4:side:c1" } };
const xz: GeomRef = { kind: "originPlane", plane: "xz" };
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const model = new HalfCubeModelImpl(fakeEngine().link, faceJoinDocument(), { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
  const dialog = (type: "constructionPlane" | "constructionAxis") =>
    new DatumCommand(model, { type, defaultName: (n) => `${type}${n}`, settings: () => model.document.getSnapshot().settings, decimalComma: true }, null);
  return { model, store: model.document, dialog };
}
const lastOf = <F>(doc: HalfCubeDocument) => doc.timeline.at(-1) as F;

describe("a step around the axis of a round face", () => {
  it("made and edited in the dialog stores the face, the plane and the angle, and nothing of the shown model", async () => {
    const { model, store, dialog } = setup();
    const view = vi.spyOn(model, "getModelView");
    const command = dialog("constructionPlane");
    command.begin("tangentAngle");
    view.mockClear();
    command.setRef("face", cylinder);
    expect(view).not.toHaveBeenCalled();
    command.setRef("plane", xz);
    command.setText("-30");
    await settle();
    expect(await command.confirm()).toBe(true);
    const made = lastOf<ConstructionPlaneFeature>(store.getSnapshot());
    const definition = { kind: "tangentAngle", face: { body: "b1", face: "f4:side:c1" }, plane: xz, angle: { value: -30, unit: "deg" } };
    expect(made.definition).toEqual(definition);

    command.edit(made.id);
    expect(command.getState().refs).toEqual({ face: cylinder, plane: xz });
    command.setText("45");
    await settle();
    expect(await command.confirm()).toBe(true);
    expect(lastOf<ConstructionPlaneFeature>(store.getSnapshot()).definition).toEqual({ ...definition, angle: { value: 45, unit: "deg" } });
  });

  it("made and edited by a command stores the face alone", async () => {
    const { model, store } = setup();
    const { feature } = okResult<{ feature: string }>(await model.commands.run("constructionAxis.create", { face: { body: "b1", face: "f4:side:c1" } }));
    const definition = () => (store.getSnapshot().timeline.find((f) => f.id === feature) as ConstructionAxisFeature).definition;
    expect(definition()).toEqual({ kind: "faceAxis", face: { body: "b1", face: "f4:side:c1" } });
    okResult(await model.commands.run("constructionAxis.edit", { feature, edge: { body: "b1", edge: "f2:lateral:p2" } }));
    expect(definition()).toEqual({ kind: "edge", edge: { body: "b1", edge: "f2:lateral:p2" } });
    okResult(await model.commands.run("constructionAxis.edit", { feature, face: { body: "b1", face: "f5:side:c2" } }));
    expect(definition()).toEqual({ kind: "faceAxis", face: { body: "b1", face: "f5:side:c2" } });
  });
});
