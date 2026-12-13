// A small document for the tests of "who uses what" (the panel "Wird benutzt von" of the parameter dialog): a plate with parameters that use each other, two
// sketches whose dimensions use parameters, an extrusion whose distance uses a parameter, and a dimension that uses another dimension by its name.
//
//   Breite 40       Wand 4          Reserve 12 (used by nothing)
//   Innen   = Breite - 2 * Wand      Loch = Breite - 20
//   Skizze1 (f1): d5 = Breite   d6 = Innen   d9 = Breite + Innen (uses a parameter directly and one through Innen)
//   Extrusion1 (f2): distance = Wand
//   Skizze2 (f3): d7 = Loch * 2   d8 = d5 + 1 (uses the dimension d5 of Skizze1 by name)   d10 = 20 (a plain number)
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import { addParameter } from "../../../app/src/document/parameters.ts";
import { DocumentStore } from "../../../app/src/document/store.ts";
import type { Dimension, ExtrudeFeature, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";

const mm = (value: number, expression?: string) => ({ value, unit: "mm" as const, ...(expression !== undefined ? { expression } : {}) });
const label = { x: 0, y: 0 };
const dim = (id: string, number: number, refs: string[], value: ReturnType<typeof mm>): Dimension => ({ id, kind: "distance", refs, value, driving: true, number, label });

function sketch(id: string, name: string, constraints: Dimension[]): SketchFeature {
  return {
    id,
    type: "sketch",
    name,
    component: "root",
    visible: true,
    plane: { kind: "originPlane", plane: "xy" },
    sketch: {
      points: [
        { id: `${id}p1`, x: 0, y: 0 },
        { id: `${id}p2`, x: 40, y: 0 },
      ],
      lines: [{ id: `${id}l1`, p1: `${id}p1`, p2: `${id}p2`, construction: false }],
      circles: [],
      constraints,
    },
  };
}

export interface UsageFixture {
  store: DocumentStore;
  doc: HalfCubeDocument;
  /** Ids of the parameters by name. */
  id: Record<"Breite" | "Wand" | "Innen" | "Loch" | "Reserve", string>;
}

export function usageFixture(): UsageFixture {
  const store = new DocumentStore(createEmptyDocument({ rootName: "Teil", documentId: "doc" }));
  for (const [name, text] of [["Breite", "40"], ["Wand", "4"], ["Innen", "Breite - 2 * Wand"], ["Loch", "Breite - 20"], ["Reserve", "12"]] as const) addParameter(store, name, text);
  const base = store.getSnapshot();
  const extrude: ExtrudeFeature = {
    id: "f2",
    type: "extrude",
    name: "Extrusion1",
    component: "root",
    profile: { sketch: "f1", region: "f1l1" },
    extent: "oneSide",
    distance: mm(4, "Wand"),
    operation: "newBody",
    body: "b1",
  };
  const doc: HalfCubeDocument = {
    ...base,
    nextId: 30,
    nextParameter: 9,
    components: [{ id: "root", name: "Teil", bodies: [{ id: "b1", name: "Körper1", createdBy: "f2", visible: true }] }],
    timeline: [
      sketch("f1", "Skizze1", [dim("c1", 5, ["f1l1"], mm(40, "Breite")), dim("c2", 6, ["f1l1"], mm(32, "Innen")), dim("c3", 9, ["f1l1"], mm(72, "Breite + Innen"))]),
      extrude,
      sketch("f3", "Skizze2", [dim("c4", 7, ["f3l1"], mm(40, "Loch * 2")), dim("c5", 8, ["f3l1"], mm(41, "d5 + 1")), dim("c6", 10, ["f3l1"], mm(20))]),
    ],
  };
  store.commit(doc);
  const find = (name: string): string => store.getSnapshot().parameters.find((p) => p.name === name)!.id;
  return { store, doc: store.getSnapshot(), id: { Breite: find("Breite"), Wand: find("Wand"), Innen: find("Innen"), Loch: find("Loch"), Reserve: find("Reserve") } };
}
