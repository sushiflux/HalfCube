// The step kind "cadImport", the base step: the solid bodies of a STEP or IGES file, kept as they were read, without any history of how they were made.
// It is made when such a file is opened (files/import.ts) and has no dialog of its own. What the kind makes and needs is answered by its rules
// (document/kinds/cadImport.ts).
import type { CadImportFeature } from "../../document/types.ts";
import type { GlyphName } from "../../ui/glyph-data.ts";
import { defineStepFromRules } from "../from-rules.ts";

export const CAD_IMPORT_GLYPH: GlyphName = "fnBox";

export default defineStepFromRules<CadImportFeature>("cadImport", CAD_IMPORT_GLYPH);
