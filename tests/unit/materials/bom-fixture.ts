// A small document for the tests of the bill of materials: two components, a few bodies with and without a material, one hidden.
import { createEmptyDocument } from "../../../app/src/document/create.ts";
import type { Body, HalfCubeDocument } from "../../../app/src/document/types.ts";
import type { BomModelView } from "../../../app/src/materials/bom-model.ts";

export const body = (id: string, name: string, extra: Partial<Body> = {}): Body => ({ id, name, createdBy: "f1", visible: true, ...extra });

/** Steel 7.85 and PLA 1.24 g/cm^3 (the ids are those of the document's own counter). */
export function bomDocument(components: HalfCubeDocument["components"], massUnit?: "kg" | "lb"): HalfCubeDocument {
  const base = createEmptyDocument({ rootName: "Teil", documentId: "doc" });
  return {
    ...base,
    settings: { ...base.settings, ...(massUnit ? { massUnit } : {}) },
    materials: [
      { id: "x1", name: "Stahl", density: 7.85, source: "custom" },
      { id: "x2", name: "PLA", density: 1.24, source: "custom" },
    ],
    components,
  };
}

/** The model's bodies by id with the volume in mm^3. */
export const modelOf = (volumes: Record<string, number>, preview: readonly string[] = []): BomModelView => ({
  bodies: Object.entries(volumes).map(([id, volume]) => ({ id, volume, ...(preview.includes(id) ? { preview: true } : {}) })),
});
