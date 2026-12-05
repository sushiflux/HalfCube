// German texts of the command "Abhängigkeiten automatisch setzen" in the sketch: the name of its toolbar button and what the hint bar says
// afterwards; put into sketch.* of the catalogue (i18n/core.ts, mergeTexts). English has to match this shape exactly
// (en/sketch/auto-constrain.ts is typed against it).
const texts = {
  tools: {
    auto: "Abhängigkeiten automatisch setzen",
  },
  notice: {
    autoNone: "Keine passenden Abhängigkeiten gefunden.",
    autoSetOne: "Eine Abhängigkeit gesetzt.",
    autoSetMany: "{count} Abhängigkeiten gesetzt.",
    autoCut: "Nicht alle geprüft, führe den Befehl erneut aus.",
    autoUnavailable: "Diese Skizze kann keine Abhängigkeiten automatisch setzen.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "auto-constrain": typeof texts;
  }
}
