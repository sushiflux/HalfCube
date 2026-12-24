// The size of the construction planes and axes the main window hands to the 3D view: a plane on a body face
// centred on it and 8 mm larger on every side, other planes and axes over the bodies, the old fixed size without bodies.
import { describe, expect, it } from "vitest";
import type { ConstructionAxisFeature, ConstructionPlaneFeature, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { StepStatus } from "../../../app/src/engine/generated/protocol.ts";
import { CONSTRUCTION_PICK_HALF_MM, constructionPickablesOf, type DatumBody } from "../../../app/src/screens/main/construction-pickables.ts";
import { DATUM_MARGIN_MM } from "../../../app/src/viewport/construction-extent.ts";
import { faceJoinDocument } from "../../fixtures/engine/cases.ts";

/** A box 100 x 70 x 36 with its top face as triangles 0 and 1 and a side face as triangles 2 and 3. */
const body = (id = "b1", preview = false): DatumBody => ({
  id,
  preview,
  bbox: { min: { x: 0, y: 0, z: 0 }, max: { x: 100, y: 70, z: 36 } },
  faces: [
    { name: "f2:end", triangleStart: 0, triangleCount: 2 },
    { name: "f2:side:l1#1", refName: "f2:side:l1", triangleStart: 2, triangleCount: 2 },
  ],
  mesh: {
    positions: [0, 0, 36, 100, 0, 36, 100, 70, 36, 0, 70, 36, 100, 0, 0, 100, 70, 0],
    indices: [0, 1, 2, 0, 2, 3, 1, 4, 5, 1, 5, 2],
  },
});

const offsetPlane = (id: string, plane: Extract<ConstructionPlaneFeature["definition"], { kind: "offset" }>["plane"], visible = true): ConstructionPlaneFeature => ({
  id,
  type: "constructionPlane",
  name: id,
  component: "root",
  visible,
  definition: { kind: "offset", plane, distance: { value: 24, unit: "mm" } },
});
const axis = (id: string): ConstructionAxisFeature => ({ id, type: "constructionAxis", name: id, component: "root", visible: true, definition: { kind: "edge", edge: { body: "b1", edge: "f2:lateral:p1" } } });
const docWith = (...f: (ConstructionPlaneFeature | ConstructionAxisFeature)[]): HalfCubeDocument => ({ ...faceJoinDocument(), timeline: [...faceJoinDocument().timeline, ...f] });
const ok = (featureId: string, datum: NonNullable<StepStatus["datum"]>): StepStatus => ({ featureId, state: "ok", cached: false, ms: 0, datum });
const originOf = (item: unknown) => (item as { frame: { origin: number[] } }).frame.origin;
const up24 = ok("f7", { kind: "plane", origin: { x: 0, y: 0, z: 60 }, direction: { x: 0, y: 0, z: 1 } });

describe("a construction plane made from a body face", () => {
  it("sits centred on the face and is 8 mm larger than it on every side", () => {
    const doc = docWith(offsetPlane("f7", { kind: "bodyFace", face: { body: "b1", face: "f2:end" } }));
    const [item] = constructionPickablesOf(doc, [up24], undefined, [body()]);
    expect(item).toMatchObject({ type: "plane", stepId: "f7", halfWidth: 50 + DATUM_MARGIN_MM, halfHeight: 35 + DATUM_MARGIN_MM });
    // Centre of the top face (50, 35), lifted to the plane's height.
    expect(originOf(item)).toEqual([50, 35, 60]);
  });

  it("finds the face by the short name a reference stores, and by the one piece left of a shorter name", () => {
    const side = (name: string) => constructionPickablesOf(docWith(offsetPlane("f7", { kind: "bodyFace", face: { body: "b1", face: name } })), [up24], undefined, [body()])[0] as { halfWidth: number; halfHeight: number };
    // The side face has its two triangles over x 100, y 0..70, z 0..36; seen on the plane z = 60 its extent is y 0..70 and x 100.
    expect(side("f2:side:l1").halfHeight).toBe(35 + DATUM_MARGIN_MM);
    expect(side("f2:side:l1#1").halfHeight).toBe(35 + DATUM_MARGIN_MM);
    expect(side("f2:side:l1").halfWidth).toBeGreaterThan(0);
  });

  it("covers the bodies when the face is not in the model any more", () => {
    const doc = docWith(offsetPlane("f7", { kind: "bodyFace", face: { body: "b1", face: "f9:gone" } }));
    expect(constructionPickablesOf(doc, [up24], undefined, [body()])[0]).toMatchObject({ halfWidth: 50 + DATUM_MARGIN_MM, halfHeight: 35 + DATUM_MARGIN_MM });
  });
});

describe("a construction plane or axis of another kind", () => {
  it("covers the bodies: centred on them, 8 mm larger, over the part (not the face)", () => {
    const doc = docWith(offsetPlane("f7", { kind: "originPlane", plane: "xy" }));
    const [item] = constructionPickablesOf(doc, [up24], undefined, [body()]);
    expect(item).toMatchObject({ halfWidth: 50 + DATUM_MARGIN_MM, halfHeight: 35 + DATUM_MARGIN_MM });
    expect(originOf(item)).toEqual([50, 35, 60]);
  });

  it("gives an axis the span of the bodies along it and the margin", () => {
    const [item] = constructionPickablesOf(docWith(axis("f8")), [ok("f8", { kind: "axis", origin: { x: 30, y: 20, z: 0 }, direction: { x: 0, y: 0, z: 1 } })], undefined, [body()]);
    expect(item).toEqual({ type: "axis", stepId: "f8", from: [30, 20, -12], to: [30, 20, 36 + DATUM_MARGIN_MM] });
  });

  it("keeps the fixed size without bodies, and ignores the body of a command's preview", () => {
    const doc = docWith(offsetPlane("f7", { kind: "originPlane", plane: "xy" }));
    const fixed = { halfWidth: CONSTRUCTION_PICK_HALF_MM, halfHeight: CONSTRUCTION_PICK_HALF_MM };
    expect(constructionPickablesOf(doc, [up24])[0]).toMatchObject(fixed);
    expect(constructionPickablesOf(doc, [up24], undefined, [body("b1", true)])[0]).toMatchObject(fixed);
  });
});

describe("a construction plane of a part that is placed", () => {
  it("covers the bodies of its own space only, not a part far away in other coordinates", () => {
    const far: DatumBody = { ...body("b9"), bbox: { min: { x: 900, y: 900, z: 0 }, max: { x: 1000, y: 1000, z: 10 } } };
    const plane = { ...offsetPlane("f7", { kind: "originPlane", plane: "xy" }), component: "h1" };
    const doc = {
      timeline: [plane],
      components: [
        { id: "root", name: "Teil", bodies: [{ id: "b9", name: "Weit", visible: true, createdBy: "f1" }] },
        { id: "h1", name: "Halter", bodies: [{ id: "b1", name: "Box", visible: true, createdBy: "f2" }] },
      ],
      occurrences: [{ id: "i1", component: "h1", in: "root" }],
    } as unknown as HalfCubeDocument;
    expect(constructionPickablesOf(doc, [up24], undefined, [body(), far])[0]).toMatchObject({ halfWidth: 50 + DATUM_MARGIN_MM, halfHeight: 35 + DATUM_MARGIN_MM });
    // Without places everything is in one space, as before.
    expect((constructionPickablesOf({ ...doc, occurrences: [] }, [up24], undefined, [body(), far])[0] as { halfWidth: number }).halfWidth).toBeGreaterThan(400);
  });
});
