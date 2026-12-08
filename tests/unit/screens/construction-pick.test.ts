// Construction geometry in the main window: the converter that makes the construction steps of the shown model pickable in the
// 3D view, and a construction plane as the plane of a sketch (a click while a plane is chosen, and "Neue Skizze" with it selected).
import { describe, expect, it } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, ConstructionPointFeature, CoordinateSystemFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { CONSTRUCTION_PICK_HALF_MM, constructionPickablesOf, type DatumBody } from "../../../app/src/screens/main/construction-pickables.ts";
import { choiceFromSelection, decidePlanePick } from "../../../app/src/screens/main/sketch-plane-pick.ts";
import type { FaceLookup } from "../../../app/src/steps/ui-types.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";

const plane = (id: string, visible = true): ConstructionPlaneFeature => ({
  id,
  type: "constructionPlane",
  name: id,
  component: "root",
  visible,
  definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: { value: 5, unit: "mm" } },
});
const axis = (id: string): ConstructionAxisFeature => ({ id, type: "constructionAxis", name: id, component: "root", visible: true, definition: { kind: "edge", edge: { body: "b1", edge: "f2:lateral:p1" } } });

function withSteps(...steps: (ConstructionPlaneFeature | ConstructionAxisFeature)[]): HalfCubeDocument {
  const doc = faceJoinDocument();
  return { ...doc, timeline: [...doc.timeline, ...steps] };
}

const ok = (featureId: string, datum: StepStatus["datum"]): StepStatus => ({ featureId, state: "ok", cached: false, ms: 0, ...(datum ? { datum } : {}) });

describe("constructionPickablesOf", () => {
  it("gives the place of a construction point, and nothing for one whose datum is a plane", () => {
    const point: ConstructionPointFeature = { id: "f7", type: "constructionPoint", name: "f7", component: "root", visible: true, definition: { kind: "vertex", vertex: { body: "b1", vertex: "f2:end:p3" } } };
    const doc = { ...faceJoinDocument(), timeline: [...faceJoinDocument().timeline, point] };
    expect(constructionPickablesOf(doc, [ok("f7", { kind: "point", origin: { x: 60, y: 40, z: 10 } })])).toEqual([{ type: "point", stepId: "f7", point: [60, 40, 10] }]);
    expect(constructionPickablesOf(doc, [ok("f7", { kind: "plane", origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } })])).toEqual([]);
  });

  it("gives a square for each plane with the axes of a new sketch on it, and a piece of each axis", () => {
    const doc = withSteps(plane("f7"), axis("f8"));
    const items = constructionPickablesOf(doc, [
      ok("f7", { kind: "plane", origin: { x: 0, y: 0, z: 5 }, direction: { x: 0, y: 0, z: 2 } }),
      ok("f8", { kind: "axis", origin: { x: 60, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 1 } }),
    ]);
    expect(items).toEqual([
      { type: "plane", stepId: "f7", frame: { origin: [0, 0, 5], xAxis: [1, 0, 0], yAxis: [0, 1, 0] }, halfWidth: CONSTRUCTION_PICK_HALF_MM, halfHeight: CONSTRUCTION_PICK_HALF_MM },
      { type: "axis", stepId: "f8", from: [60, 0, -CONSTRUCTION_PICK_HALF_MM], to: [60, 0, CONSTRUCTION_PICK_HALF_MM] },
    ]);
  });

  it("gives a coordinate system its name on the origin item, and a size that follows the bodies", () => {
    const system: CoordinateSystemFeature = {
      id: "f9",
      type: "coordinateSystem",
      name: "Haltewinkel",
      component: "root",
      visible: true,
      definition: { kind: "axes", origin: { kind: "originPoint" }, xAxis: { kind: "originAxis", axis: "x" }, second: "y", secondAxis: { kind: "originAxis", axis: "y" } },
    };
    const frame = { origin: { x: 0, y: 0, z: 0 }, u: { x: 1, y: 0, z: 0 }, v: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
    const steps: StepStatus[] = [{ featureId: "f9", state: "ok", cached: false, ms: 0, frame }];
    const plain = constructionPickablesOf({ timeline: [system] }, steps);
    const origin = plain.find((i) => i.stepId === "f9:origin");
    expect(origin).toMatchObject({ type: "point", label: "Haltewinkel" });
    expect(plain.filter((i) => i.type !== "point" || i.stepId === "f9:origin")).toHaveLength(plain.length);
    const planeSize = (items: ReturnType<typeof constructionPickablesOf>) => items.find((i) => i.type === "plane" && i.stepId === "f9:xy") as { halfWidth: number };
    // Bodies 1000 mm across the diagonal make the planes larger than the plain size.
    const body = { id: "b1", preview: false, bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 600, y: 600, z: 600 } }, faces: [] } as unknown as DatumBody;
    expect(planeSize(constructionPickablesOf({ timeline: [system] }, steps, CONSTRUCTION_PICK_HALF_MM, [body])).halfWidth).toBeGreaterThan(planeSize(plain).halfWidth);
  });

  it("leaves out hidden steps, failed steps, steps without a datum and a datum of the wrong kind", () => {
    const doc = withSteps(plane("f7", false), plane("f8"), plane("f9"), plane("f10"));
    const items = constructionPickablesOf(doc, [
      ok("f7", { kind: "plane", origin: { x: 0, y: 0, z: 5 }, direction: { x: 0, y: 0, z: 1 } }),
      { featureId: "f8", state: "error", cached: false, ms: 0, problem: { code: "datum_degenerate", message: "", refs: [] } },
      ok("f9", undefined),
      ok("f10", { kind: "axis", origin: { x: 0, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } }),
    ]);
    expect(items).toEqual([]);
  });
});

describe("a construction plane as the plane of a sketch", () => {
  const lookup: FaceLookup = () => undefined;

  it("is chosen when it comes before the sketch, refused when it comes after, and an axis is ignored", () => {
    const doc = withSteps(plane("f7"), axis("f8"));
    expect(decidePlanePick({ kind: "construction", stepId: "f7" }, { lookup, doc, sketchId: null })).toEqual({ kind: "choose", choice: { kind: "construction", step: "f7" } });
    // The sketch f1 comes before the plane f7.
    expect(decidePlanePick({ kind: "construction", stepId: "f7" }, { lookup, doc, sketchId: "f1" })).toEqual({ kind: "refuse", refusal: "notBefore" });
    expect(decidePlanePick({ kind: "construction", stepId: "f8" }, { lookup, doc, sketchId: null })).toEqual({ kind: "ignore" });
  });

  it("starts \"Neue Skizze\" on a selected construction plane", () => {
    const doc = withSteps(plane("f7"));
    expect(choiceFromSelection([{ kind: "construction", stepId: "f7" }], { lookup, doc })).toEqual({ kind: "construction", step: "f7" });
  });
});
