// A part made for the special views of a drawing, used by the specs of the views and by the check of the room for texts.
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { cylinderOn, documentWith } from "./inspect.ts";

/** A block of 80 x 40 x 50 with one slanted side and a hole from above, and a pin that stands in the hole. */
export const slantedBlock = (): HalfCubeDocument => {
  const corners = [[0, 0], [80, 0], [80, 20], [40, 50], [0, 50]] as const, ids = corners.map((_, i) => `p${100 + i}`), lines = corners.map((_, i) => `l${110 + i}`);
  return documentWith(
    [
      {
        id: "f1", type: "sketch", name: "Profil", component: "root", visible: false, plane: { kind: "originPlane", plane: "xz" },
        sketch: {
          points: corners.map(([x, y], i) => ({ id: ids[i], x, y })),
          lines: lines.map((id, i) => ({ id, p1: ids[i], p2: ids[(i + 1) % ids.length], construction: false })),
          circles: [],
          constraints: ids.map((id, i) => ({ id: `k${120 + i}`, kind: "fix", refs: [id] })),
        },
      },
      { id: "f2", type: "extrude", name: "Block", component: "root", profile: { sketch: "f1", region: lines.join(",") }, extent: "symmetric", distance: { value: 40, unit: "mm" }, operation: "newBody", body: "b1" },
      cylinderOn("f3", "Loch", [20, 0], 12, 60, { body: "b1", operation: "cut" }),
      cylinderOn("f4", "Stift", [20, 0], 12, 70, { body: "b2" }),
    ],
    [{ id: "b1", name: "Block", createdBy: "f2" }, { id: "b2", name: "Stift", createdBy: "f4" }],
  );
};
