// German texts of the toolbar entries of the group "Ändern" that are no step kind of their own (Drücken/Ziehen, Löschen, Alle berechnen); put into
// main.toolbar of the catalogue (core.ts). English has to match this shape exactly (en/main/body-modify.ts is typed against it).
const texts = {
  toolbar: {
    pressPull: "Drücken/Ziehen",
    pressPullTip: "Drücken/Ziehen: eine Fläche entlang ihrer Normalen verschieben, die Nachbarflächen folgen",
    delete: "Löschen",
    deleteTip: "Löschen: das gewählte Objekt samt den Schritten, die es erzeugt haben, aus dem Dokument nehmen",
    recompute: "Alle berechnen",
    recomputeTip: "Alle berechnen: das ganze Teil von Grund auf neu aufbauen",
  },
};

declare module "../../types.ts" {
  interface MainMessages {
    "body-modify": typeof texts;
  }
}

export default texts;
