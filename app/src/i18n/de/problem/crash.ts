// German text of step_crashed (model.sync crashedSteps, protocol/engine-protocol.json): a step that ended the engine at the last attempt
// is not built again until it changes. Put into model.problem of the catalogue (core.ts); en/problem/crash.ts is typed against it.
//
// crash_building and crash_meshing say in the window of the engine restart what the crash note named (the engine was building the step, or
// meshing a body that the step left), crash_next what happens now and what can be done. They name the step and the body by their names in the
// document, never by their ids. crash_new_step and crash_new_step_next: the step was just being made and is not in the document yet.
const texts = {
  step_crashed:
    "Dieser Schritt wurde nicht berechnet: Beim letzten Versuch ist die Engine dabei abgestürzt. Ändere seine Werte oder unterdrücke ihn; geänderte Werte werden wieder berechnet. „Alle berechnen“ in der Gruppe „Ändern“ versucht ihn mit den alten Werten noch einmal.",
  crash_building: "Die Engine ist beim Berechnen des Schritts „{step}“ abgestürzt.",
  crash_meshing: "Die Engine ist beim Darstellen des Körpers „{body}“ abgestürzt, den der Schritt „{step}“ erzeugt hat.",
  crash_next:
    "Sie startet von selbst neu. Der Schritt „{step}“ wird dann nicht noch einmal berechnet und erscheint als fehlgeschlagen; alles andere wird wie gewohnt aufgebaut. Ändere seine Werte oder unterdrücke ihn; geänderte Werte werden wieder berechnet.",
  crash_new_step: "Die Engine ist beim Berechnen des neuen Schritts abgestürzt.",
  crash_new_step_next: "Sie startet von selbst neu. Der neue Schritt wird nicht angelegt; dein Dokument bleibt, wie es war. Versuche es mit anderen Werten.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    crash: typeof texts;
  }
}

export default texts;
