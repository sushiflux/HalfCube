// German problem texts of the base step (a STEP or IGES file read once); put into model.problem of the catalogue (core.ts). English has to match this
// shape exactly (en/problem/cad-import.ts is typed against it).
const texts = {
  shape_missing: "Die Formdatei dieses Basisschritts ist nicht mehr im Programm. Öffne das Projekt erneut oder importiere die Datei noch einmal.",
  import_invalid:
    "Die Prüfung findet Fehler in Körpern dieses Basisschritts, so wie sie in der Datei stehen ({refs}). Es wurde nichts repariert; Schritte an diesen Körpern können fehlschlagen.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    "cad-import": typeof texts;
  }
}

export default texts;
