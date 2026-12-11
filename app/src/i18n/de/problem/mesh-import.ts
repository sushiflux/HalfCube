// German problem texts of the step that inserts a mesh file; put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/mesh-import.ts is typed against it). mesh_too_many is no code of its own: it is kernel_failed with the number of triangles.
const texts = {
  mesh_missing: "Die Netzdatei dieses Schritts ist nicht mehr da. Öffne den Schritt und wähle die Datei neu; Einheit und Lage bleiben erhalten.",
  mesh_too_many: "Alle Netze des Modells hätten zusammen {meshTriangles} Dreiecke, erlaubt sind {allowed}. Entferne oder unterdrücke ein anderes Netz, oder vereinfache dieses.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    "mesh-import": typeof texts;
  }
}

export default texts;
