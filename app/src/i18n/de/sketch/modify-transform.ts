// German texts of the tools that move, copy and scale: the names, the hints of the status line, the labels of the value fields and the titles of the
// dialog of a refused change. They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly
// (en/sketch/modify-transform.ts is typed against it).
const texts = {
  tools: {
    move: "Verschieben / Kopieren",
    scale: "Skalieren",
  },
  prompt: {
    moveChoose: "Verschieben: wählen, was verschoben werden soll, dann ins Leere klicken.",
    moveBase: "Bezugspunkt setzen, von dem aus verschoben und gedreht wird.",
    moveValues: "Versatz mit der Maus zeigen; Länge, Richtung und Drehung tippen. Klicken oder Enter setzt die Änderung.",
    scaleChoose: "Skalieren: wählen, was skaliert werden soll, dann ins Leere klicken.",
    scaleBase: "Bezugspunkt setzen, der an seinem Platz bleibt.",
    scaleValues: "Faktor mit der Maus zeigen oder tippen. Klicken oder Enter skaliert.",
  },
  typed: {
    moveLength: "Versatz",
    moveDirection: "Richtung",
    moveTurn: "Drehung",
    scaleFactor: "Faktor",
  },
  transform: {
    copy: "Kopie anlegen",
  },
  reject: {
    moveTitle: "Verschieben nicht möglich",
    moveLead: "Die Auswahl wurde nicht verschoben, die Skizze bleibt unverändert.",
    scaleTitle: "Skalieren nicht möglich",
    scaleLead: "Die Auswahl wurde nicht skaliert, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-transform": typeof texts;
  }
}
