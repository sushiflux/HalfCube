// German texts of the tool that edits a pattern after it was made (screens/sketch/modify/patternEdit.ts). They are put into sketch.* of the
// catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/modify-pattern.ts is typed against it).
// The fields have the texts of the tools that draw a pattern (relations.ts, sketch.typed.*).
const texts = {
  tools: {
    patternEdit: "Anordnung bearbeiten",
  },
  prompt: {
    patternEditChoose: "Anordnung bearbeiten: ein Element der Anordnung anklicken.",
    patternEditValues: "Werte tippen, Plätze mit Klick auf ihren Punkt aus- oder einschalten; Enter übernimmt, Esc verwirft.",
  },
  reject: {
    patternEditTitle: "Anordnung nicht geändert",
    patternEditLead: "Die geänderte Anordnung wurde nicht übernommen, die Skizze bleibt unverändert.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-pattern": typeof texts;
  }
}
