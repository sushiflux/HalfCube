// German texts of the tools that copy: mirror, rectangular pattern, circular pattern. They are put into sketch.* of the catalogue
// (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/relations.ts is typed against it).

const texts = {
  tools: {
    mirror: "Spiegeln",
    patternRect: "Rechteckige Anordnung",
    patternCirc: "Runde Anordnung",
  },
  prompt: {
    mirrorChoose: "Spiegeln: wählen, was gespiegelt werden soll, dann ins Leere klicken.",
    mirrorLine: "Spiegeln: Linie wählen, an der gespiegelt wird.",
    patternRectChoose: "Rechteckige Anordnung: wählen, was kopiert werden soll, dann ins Leere klicken.",
    patternRectValues: "Richtung mit der Maus zeigen, Anzahl und Abstand tippen; klicken oder Enter setzt die Anordnung.",
    patternCircChoose: "Runde Anordnung: wählen, was kopiert werden soll, dann ins Leere klicken.",
    patternCircCentre: "Mittelpunkt setzen, um den die Kopien gedreht werden.",
    patternCircValues: "Anzahl und Winkel tippen; klicken oder Enter setzt die Anordnung.",
  },
  typed: {
    count: "Anzahl",
    spacing: "Abstand",
    count2: "Anzahl 2",
    spacing2: "Abstand 2",
  },
  reject: {
    mirrorTitle: "Spiegeln nicht möglich",
    mirrorLead: "Die Spiegelung wurde nicht übernommen, die Skizze bleibt unverändert.",
    patternRectTitle: "Anordnung nicht übernommen",
    patternRectLead: "Die rechteckige Anordnung wurde nicht übernommen, die Skizze bleibt unverändert.",
    patternCircTitle: "Anordnung nicht übernommen",
    patternCircLead: "Die runde Anordnung wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    relations: typeof texts;
  }
}
