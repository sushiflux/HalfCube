// What the four primitive step kinds (box, cylinder, sphere, torus) have in common and where they differ, as data: the
// sizes each one takes with their sign rule, and whether the box can stand half on each side of its plane. The dialog, the command and the
// scripted commands are all driven by this table, so a fifth kind of this shape is one more row.
import type { BoxFeature, CylinderFeature, SphereFeature, TorusFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export type PrimitiveFeature = BoxFeature | CylinderFeature | SphereFeature | TorusFeature;
export type PrimitiveType = PrimitiveFeature["type"];

/** The fields of a primitive that hold a size (a Quantity in mm). */
export type SizeField = "width" | "depth" | "height" | "diameter" | "majorDiameter" | "minorDiameter";

/** One size of a kind: its field, and whether it may be negative (a height goes against the plane normal) or must be above 0. */
export interface SizeSpec {
  field: SizeField;
  sign: "positive" | "nonZero";
}

export interface PrimitiveSpec {
  type: PrimitiveType;
  /** The icon of the step in the tree, the timeline and the toolbar. */
  glyph: GlyphName;
  /** The sizes in the order the dialog lists them. */
  sizes: readonly SizeSpec[];
  /** The height can be switched to "symmetric" (the total thickness, half on each side of the plane); only the box has it. */
  symmetric: boolean;
  /** The toolbar rank in the group "Erstellen" (after the extrusion at 20). */
  rank: number;
}

export const PRIMITIVES: Readonly<Record<PrimitiveType, PrimitiveSpec>> = {
  box: {
    type: "box",
    glyph: "fnBox",
    sizes: [
      { field: "width", sign: "positive" },
      { field: "depth", sign: "positive" },
      { field: "height", sign: "nonZero" },
    ],
    symmetric: true,
    rank: 60,
  },
  cylinder: {
    type: "cylinder",
    glyph: "fnCylinder",
    sizes: [
      { field: "diameter", sign: "positive" },
      { field: "height", sign: "nonZero" },
    ],
    symmetric: false,
    rank: 61,
  },
  sphere: { type: "sphere", glyph: "fnSphere", sizes: [{ field: "diameter", sign: "positive" }], symmetric: false, rank: 62 },
  torus: {
    type: "torus",
    glyph: "fnTorus",
    sizes: [
      { field: "majorDiameter", sign: "positive" },
      { field: "minorDiameter", sign: "positive" },
    ],
    symmetric: false,
    rank: 63,
  },
};

/** The smallest size the kernel takes (mm): the twin of kMinPrimitiveSizeMm in engine/src/features/primitive_ops.hpp. A smaller size counts as 0. */
export const MIN_PRIMITIVE_SIZE_MM = 1e-7;

export const isPrimitiveFeature = (feature: { type: string }): feature is PrimitiveFeature => Object.hasOwn(PRIMITIVES, feature.type);
