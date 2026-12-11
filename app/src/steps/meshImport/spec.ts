// What the step "insert mesh" is made of, as data: the units a mesh file can be meant in, and which one is guessed.
import type { LengthUnit, MeshImportFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";

export const MESH_GLYPH: GlyphName = "fnInsertMesh";

export type MeshUnit = MeshImportFeature["unit"];

/** The units in the order the dialog lists them, and how long one unit is in mm (the engine's numbers: engine/src/features/mesh_import.cpp). */
export const MM_PER_UNIT: Readonly<Record<MeshUnit, number>> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 } satisfies Record<LengthUnit, number>;
export const MESH_UNITS = Object.keys(MM_PER_UNIT) as readonly MeshUnit[];

export const MESH_AXES = ["x", "y", "z"] as const;
export type MeshAxis = (typeof MESH_AXES)[number];

interface Box {
  min: Readonly<Record<MeshAxis, number>>;
  max: Readonly<Record<MeshAxis, number>>;
}

/** The size of the box along the three axes, times a factor. */
export const sizeOf = (box: Box, factor = 1): readonly [number, number, number] => [(box.max.x - box.min.x) * factor, (box.max.y - box.min.y) * factor, (box.max.z - box.min.z) * factor];

/**
 * A guess, because STL and OBJ files carry no unit: nearly all of them are written in millimetres. A mesh that is nowhere longer than one unit would be a
 * crumb then; programs that work in metres write such numbers. The dialog says that it is a guess and shows the size it gives.
 */
export function guessUnit(box: Box): MeshUnit {
  return Math.max(...sizeOf(box)) < 1 ? "m" : "mm";
}

export const isMeshImportFeature = (feature: { type: string }): feature is MeshImportFeature => feature.type === "meshImport";
