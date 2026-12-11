// The step kind "meshImport": the triangles of a mesh file as a body of their own. The body has no exact faces or edges, so no step that works on those
// takes it. What the kind makes and needs is answered by its rules (document/kinds/meshImport.ts). Its tool is a tool of the register
// (screens/main/toolbar/mesh-insert.ts).
import type { MeshImportFeature } from "../../document/types.ts";
import { defineStepFromRules } from "../from-rules.ts";
import { defineMeshImportCommands } from "./commands.ts";
import { MESH_GLYPH } from "./spec.ts";

export default defineStepFromRules<MeshImportFeature>("meshImport", MESH_GLYPH, { defineCommands: defineMeshImportCommands });
