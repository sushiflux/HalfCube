// The seven parts of a coordinate system in the window: drawn and pickable from the engine's frame, taken by the fields of the other dialogs, marked as
// chosen, and as the plane of a sketch.
import { describe, expect, it } from "vitest";
import type { CoordinateSystemFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { HalfCubeModelImpl } from "../../../app/src/model/halfcube-model.ts";
import { constructionPickablesOf } from "../../../app/src/screens/main/construction-pickables.ts";
import { decidePlanePick } from "../../../app/src/screens/main/sketch-plane-pick.ts";
import { datumPick } from "../../../app/src/steps/construction-common/pick.ts";
import { slotForPick } from "../../../app/src/steps/construction-common/methods.ts";
import { entityOfGeom } from "../../../app/src/steps/construction-common/use-datum-step.tsx";
import { pickGeomRef } from "../../../app/src/ui/feature-dialog/index.ts";
import { COORDINATE_SYSTEM_PARTS, coordinateSystemPartId, type CoordinateSystemPart } from "../../../app/src/viewport/construction-pick.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";
import { fakeEngine, okResult } from "../commands/helpers.ts";

const system: CoordinateSystemFeature = {
  id: "f90",
  type: "coordinateSystem",
  name: "Koordinatensystem1",
  component: "root",
  visible: true,
  definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis: { kind: "originAxis", axis: "x" }, second: "y", secondAxis: { kind: "originAxis", axis: "y" } },
};
const frame = { origin: { x: 5, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
const status: StepStatus = { featureId: "f90", state: "ok", cached: false, ms: 0, frame };
const pickOf = (part: CoordinateSystemPart) => ({ kind: "construction" as const, stepId: coordinateSystemPartId("f90", part) });
const geomOf = (part: CoordinateSystemPart) => ({ kind: "coordinateSystem" as const, step: "f90", part });
const WANT = { xy: "plane", xz: "plane", yz: "plane", x: "axis", y: "axis", z: "axis", origin: "point" } as const;

describe("the parts in the view", () => {
  it("are seven items while the step is visible and worked, else none", () => {
    expect(constructionPickablesOf({ timeline: [system] }, [status]).map((i) => i.stepId)).toEqual(COORDINATE_SYSTEM_PARTS.map((p) => coordinateSystemPartId("f90", p)));
    expect(constructionPickablesOf({ timeline: [{ ...system, visible: false }] }, [status])).toEqual([]);
    const { frame: _frame, ...failed } = status;
    expect(constructionPickablesOf({ timeline: [system] }, [{ ...failed, state: "error" }])).toEqual([]);
  });

  it("are marked by the reference a step stores", () => {
    for (const part of COORDINATE_SYSTEM_PARTS) expect(entityOfGeom(geomOf(part), [])).toEqual(pickOf(part));
  });
});

describe("the parts as references of other steps", () => {
  const timeline = [system];
  const host = { bodies: [], stepType: (id: string) => timeline.find((f) => f.id === id)?.type };

  it("serve the fields that take what they are, and no others", () => {
    for (const part of COORDINATE_SYSTEM_PARTS) {
      for (const want of ["plane", "axis", "point", "curve"] as const) {
        const expected = want === WANT[part] ? { ok: true, geom: geomOf(part) } : { ok: false };
        expect(pickGeomRef(pickOf(part), want, host)).toMatchObject(expected);
      }
    }
  });

  it("serve the construction dialogs", () => {
    for (const method of ["angle", "twoLines"] as const) {
      expect(datumPick(pickOf("xz"), { bodies: [], timeline }, method)).toEqual({ asPlane: geomOf("xz") });
      expect(datumPick(pickOf("z"), { bodies: [], timeline }, method)).toEqual({ asAxis: geomOf("z") });
      expect(datumPick(pickOf("origin"), { bodies: [], timeline }, method)).toEqual({ asPoint: geomOf("origin") });
    }
    expect(slotForPick("threePoints", {}, { asPoint: geomOf("origin") })).toEqual({ key: "point1", geom: geomOf("origin") });
  });
});

describe("a sketch on a plane of a coordinate system", () => {
  const base = faceJoinDocument();
  const doc: HalfCubeDocument = { ...base, timeline: [...base.timeline, system] };
  const ctx = { lookup: () => undefined, doc, sketchId: null };

  it("is chosen with a click on the plane; an axis and the origin are no planes, and a later system is refused", () => {
    expect(decidePlanePick(pickOf("yz"), ctx)).toEqual({ kind: "choose", choice: geomOf("yz") });
    for (const part of ["x", "origin"] as const) expect(decidePlanePick(pickOf(part), ctx)).toEqual({ kind: "ignore" });
    expect(decidePlanePick(pickOf("yz"), { ...ctx, sketchId: base.timeline[0]!.id })).toEqual({ kind: "refuse", refusal: "notBefore" });
  });

  it("stores the plane and no up direction", async () => {
    const engine = fakeEngine({ stepExtra: (s) => (s.type === "coordinateSystem" || s.type === "sketch" ? { frame } : null) });
    const model = new HalfCubeModelImpl(engine.link, doc, { names: { sketch: (i) => `Skizze${i}`, extrude: (i) => `Extrusion${i}`, body: (i) => `Körper${i}` } });
    await new Promise((r) => setTimeout(r, 0));
    const { sketch } = okResult<{ sketch: string }>(await model.commands.run("sketch.create", { coordinateSystemPlane: { step: "f90", part: "xz" } }));
    expect(model.document.getSnapshot().timeline.find((f) => f.id === sketch)).toMatchObject({ type: "sketch", plane: geomOf("xz") });
    expect(await model.commands.run("sketch.create", { coordinateSystemPlane: { step: "f1", part: "xz" } })).toMatchObject({ ok: false });
  });
});
