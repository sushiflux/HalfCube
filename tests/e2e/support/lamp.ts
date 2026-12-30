// A floor lamp as a user would model it, for the specs of glowing parts: a flat foot with a pole, a thin shade on a cross bar, a bulb inside, and beside it a low
// round table with a ball on it. All in mm, standing on the ground. With `globe` the lamp has a closed hollow globe of glass around the bulb instead of the shade.
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { boxOn, cylinderOn, documentWith, sphereOn } from "./inspect.ts";

const mm = (value: number) => ({ value, unit: "mm" as const });
const up = { x: 0, y: 1, z: 0 };
/** A plane at a height above the ground, and a step on it. */
const level = (id: string, height: number) => ({ id, type: "constructionPlane", name: id, component: "root", visible: false, definition: { kind: "offset", plane: { kind: "originPlane", plane: "xy" }, distance: mm(height) } });
const on = <T extends object>(plane: string, step: T) => ({ ...step, plane: { kind: "construction", step: plane, up } });

export const LAMP = { stand: "b1", shade: "b2", bulb: "b3", table: "b4", ball: "b5" } as const;

export function lampDocument({ globe = false }: { globe?: boolean } = {}): HalfCubeDocument {
  const timeline = [
    cylinderOn("f1", "Foot", [0, 0], 280, 24, { body: LAMP.stand }),
    cylinderOn("f2", "Pole", [0, 0], 22, 1290, { body: LAMP.stand, operation: "join" }),
    level("f3", 1180),
    level("f4", 1330),
    level("f5", 1290),
    ...(globe
      ? [on("f4", sphereOn("f6", "Globe", [0, 0], 300, { body: LAMP.shade })), on("f4", sphereOn("f7", "Hollow", [0, 0], 288, { body: LAMP.shade, operation: "cut" }))]
      : [
          on("f3", cylinderOn("f6", "Shade", [0, 0], 420, 300, { body: LAMP.shade })),
          on("f3", cylinderOn("f7", "Hollow", [0, 0], 408, 300, { body: LAMP.shade, operation: "cut" })),
          on("f5", boxOn("f8", "Bar", [0, 0], [412, 6, 6], { body: LAMP.stand, operation: "join" })),
        ]),
    on("f4", sphereOn("f9", "Bulb", [0, 0], 90, { body: LAMP.bulb })),
    cylinderOn("f10", "Table", [480, -60], 420, 420, { body: LAMP.table }),
    level("f11", 490),
    on("f11", sphereOn("f12", "Ball", [480, -60], 140, { body: LAMP.ball })),
  ];
  return documentWith(timeline, [
    { id: LAMP.stand, name: "Ständer", createdBy: "f1" },
    { id: LAMP.shade, name: globe ? "Glaskugel" : "Schirm", createdBy: "f6" },
    { id: LAMP.bulb, name: "Birne", createdBy: "f9" },
    { id: LAMP.table, name: "Tisch", createdBy: "f10" },
    { id: LAMP.ball, name: "Kugel", createdBy: "f12" },
  ]);
}
