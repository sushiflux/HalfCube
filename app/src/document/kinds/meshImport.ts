// The rules of the step kind "meshImport": the triangles of a mesh file as a body of their own. The step refers to nothing in the document; the file
// itself is kept beside it, found by its checksum. The place and the unit have no limits beyond the schema and the model extent.
import type { MeshImportFeature } from "../types.ts";
import { defineKind } from "./types.ts";

export const meshImportRules = defineKind<MeshImportFeature>({
  type: "meshImport",
  refs: () => [],
  operation: (feature) => ({ operation: "newBody", body: feature.body }),
});
