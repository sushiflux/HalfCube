// Whether the tool "Insert mesh" is in the toolbar. It is not: STL, OBJ and 3MF files come in through the command "Import…" (files/import-model.ts, the import
// dialog), which makes the same step. The step itself, its dialog for editing it later and its commands stay; a document that has such a step loads and keeps it.
export const MESH_IMPORT_READY: boolean = false;
