// A document for the tests of timeline editing: two chains of steps, one with a sketch on a face and a join, one with a face extrusion.
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, Dimension, ExtrudeFeature, Feature, HalfCubeDocument, SketchFeature } from "../../../app/src/document/types.ts";

export function sketch(id: string, name: string, over: Partial<SketchFeature> = {}, dimension?: Partial<Dimension>): SketchFeature {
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
        { id: `${id}p2`, x: 10, y: 0 },
      ],
      lines: [{ id: `${id}l1`, p1: `${id}p1`, p2: `${id}p2`, construction: false }],
      circles: [],
      constraints: dimension
        ? [{ id: `${id}d`, kind: "distance", refs: [`${id}l1`], value: { value: 10, unit: "mm" }, driving: true, label: { x: 0, y: 3 }, ...dimension }]
        : [],
    },
    ...over,
  };
}

export function extrude(id: string, name: string, body: string, over: Partial<ExtrudeFeature> = {}): ExtrudeFeature {
  return { id, type: "extrude", name, component: "root", extent: "oneSide", distance: { value: 10, unit: "mm" }, operation: "newBody", body, ...over };
}

export const body = (id: string, name: string, createdBy: string): Body => ({ id, name, createdBy, visible: true });

/**
 * f1 Skizze1 -> f2 Extrusion1 (body b1) -> f3 Skizze2 on the end face of b1 -> f4 Extrusion2 joins b1 from f3;
 * f5 Skizze3 -> f6 Extrusion3 (body b2) -> f7 Extrusion4 joins b2 through its end face.
 */
export function fixture(): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc-timeline-edit" });
  const timeline: Feature[] = [
    sketch("f1", "Skizze1"),
    extrude("f2", "Extrusion1", "b1", { profile: { sketch: "f1", region: "r" } }),
    sketch("f3", "Skizze2", { plane: { kind: "bodyFace", face: { body: "b1", face: "f2:end" }, up: { x: 0, y: 1, z: 0 } } }),
    extrude("f4", "Extrusion2", "b1", { profile: { sketch: "f3", region: "r" }, operation: "join" }),
    sketch("f5", "Skizze3"),
    extrude("f6", "Extrusion3", "b2", { profile: { sketch: "f5", region: "r" } }),
    extrude("f7", "Extrusion4", "b2", { face: { body: "b2", face: "f6:end" }, operation: "join" }),
  ];
  return { ...base, nextId: 20, components: [{ id: "root", name: "Teil", bodies: [body("b1", "Körper1", "f2"), body("b2", "Körper2", "f6")] }], timeline };
}
