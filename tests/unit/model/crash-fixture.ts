// A document for the tests of the crash note: two bodies, the box of f2 (b1) and a disc of f4 (b2) from the sketch f3, so that f4 or the
// sketch f3 can be the step that ends the engine while b1 stays.
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { document, mmQ, rectangle } from "../../fixtures/engine/cases.ts";

export function twoBodies(): HalfCubeDocument {
  const base = document(rectangle(3));
  return {
    ...base,
    components: [{ ...base.components[0]!, bodies: [...base.components[0]!.bodies, { id: "b2", name: "Körper2", createdBy: "f4", visible: true }] }],
    timeline: [
      ...base.timeline,
      {
        id: "f3",
        type: "sketch",
        name: "Skizze2",
        component: "root",
        visible: true,
        plane: { kind: "originPlane", plane: "xz" },
        sketch: { points: [{ id: "m", x: 1, y: -1 }], lines: [], circles: [{ id: "c1", center: "m", radius: 12, construction: false }], constraints: [] },
      },
      { id: "f4", type: "extrude", name: "Extrusion2", component: "root", profile: { sketch: "f3", region: "c1" }, extent: "oneSide", distance: mmQ(5), operation: "newBody", body: "b2" },
    ],
  };
}
