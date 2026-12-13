// German texts of the projection tools of the sketch ("Projizieren", "Schnittmenge"), their switch "Ganzer Körper" and "Verknüpfung lösen"
// (screens/sketch/project/). They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to
// match this shape exactly (en/sketch/project.ts is typed against it).

const texts = {
  tools: {
    project: "Projizieren",
    intersect: "Schnittmenge",
  },
  prompt: {
    projectPick: "Projizieren: Kante oder Fläche eines Körpers anklicken. Sie bleibt mit dem Körper verknüpft.",
    projectPickBody: "Projizieren: Körper anklicken, sein Umriss kommt in die Skizze.",
    intersectPick: "Schnittmenge: Fläche oder Kante eines Körpers anklicken, die die Skizzenebene schneidet.",
    intersectPickBody: "Schnittmenge: Körper anklicken, sein Schnitt mit der Skizzenebene kommt in die Skizze.",
    projectNoView: "Projizieren geht nur mit der 3D-Ansicht.",
  },
  project: {
    wholeBody: "Ganzer Körper",
    unlink: "Verknüpfung lösen",
    unlinkHint: "Macht die projizierte Geometrie zu eigener, fester Geometrie der Skizze.",
    remove: "Projektion entfernen",
    removeHint: "Nimmt die Projektion aus der Skizze: alles, was sie gebracht hat, verschwindet mit den Abhängigkeiten und Maßen daran. Entf macht dasselbe.",
  },
  reject: {
    projectTitle: "Projektion nicht geändert",
    projectLead: "Die Projektion wurde nicht geändert, die Skizze bleibt unverändert.",
    intersectTitle: "Schnittmenge nicht übernommen",
    intersectLead: "Die Schnittmenge wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    project: typeof texts;
  }
}
