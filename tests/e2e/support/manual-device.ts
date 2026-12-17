// The made-up demo device of the manual's component figures: a small 3D printer made of boxes, with a print head that holds two components (names in the
// language of the manual). Used by manual-screenshots-components and manual-screenshots-exchange.
import type { HalfCubeDocument } from "../../../app/src/document/types.ts";
import { boxOn, cylinderOn, documentWith } from "./inspect.ts";
import type { Lang } from "./manual-shots.ts";

export type Names = Record<Lang, string>;

/** id, names, parent, colour number (the top component is always grey). */
export const COMPONENTS: readonly [id: string, name: Names, parent: string | null, color: number | null][] = [
  ["root", { de: "3D-Drucker", en: "3D printer" }, null, null],
  ["c1", { de: "Gehäuse", en: "Housing" }, "root", 0],
  ["c2", { de: "Rahmen", en: "Frame" }, "root", 4],
  ["c3", { de: "Druckbett", en: "Print bed" }, "root", 6],
  ["c4", { de: "Druckkopf", en: "Print head" }, "root", 8],
  ["c5", { de: "Düse", en: "Nozzle" }, "c4", 10],
  ["c6", { de: "Lüfter", en: "Fan" }, "c4", 9],
];

/** A small assembly of boxes: a housing around a frame, a bed and a print head with two components in it. */
export function printer(lang: Lang): HalfCubeDocument {
  const place: Record<string, string> = { b1: "c1", b2: "c1", b3: "c2", b4: "c2", b5: "c3", b6: "c4", b7: "c4", b8: "c5", b9: "c6" };
  const n = (de: string, en: string): string => (lang === "de" ? de : en);
  const parts = [
    boxOn("f1", n("Bodenplatte", "Base plate"), [0, 0], [240, 200, 6], { body: "b1" }),
    boxOn("f2", n("Rückwand", "Back wall"), [0, 97], [240, 6, 160], { body: "b2" }),
    boxOn("f3", n("Pfosten links", "Left post"), [-112, -90], [12, 12, 160], { body: "b3" }),
    boxOn("f4", n("Pfosten rechts", "Right post"), [112, -90], [12, 12, 160], { body: "b4" }),
    boxOn("f5", n("Bett", "Bed"), [0, 10], [140, 120, 30], { body: "b5" }),
    boxOn("f6", n("Schlitten", "Carriage"), [0, -20], [40, 34, 90], { body: "b6" }),
    boxOn("f7", n("Schiene", "Rail"), [0, 10], [200, 10, 100], { body: "b7" }),
    cylinderOn("f8", n("Düse", "Nozzle"), [0, -45], 16, 70, { body: "b8" }),
    boxOn("f9", n("Lüfterrad", "Fan wheel"), [32, -24], [18, 24, 80], { body: "b9" }),
  ];
  const doc = documentWith([], []);
  return {
    ...doc,
    timeline: parts.map((p) => ({ ...p, component: place[p.body]! })) as unknown as HalfCubeDocument["timeline"],
    components: COMPONENTS.map(([id, name, parent, color]) => ({
      ...doc.components[0]!,
      id,
      name: name[lang],
      ...(parent !== null && parent !== "root" ? { parent } : {}),
      ...(color !== null ? { color } : {}),
      bodies: parts.filter((p) => place[p.body] === id).map((p) => ({ id: p.body, name: p.name, createdBy: p.id, visible: true })),
    })) as HalfCubeDocument["components"],
  };
}
