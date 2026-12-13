// German texts of the findings of the solver: the palette line for constraints that are partly fixed already and the
// words of a refusal that names nothing. They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match
// this shape exactly (en/sketch/diagnosis.ts is typed against it).
const texts = {
  status: {
    partialHint: "Zum Teil schon festgelegt: {list}. Die Skizze wird trotzdem gelöst.",
    explainedLead: "Schon festgelegt durch:",
    explainedTail: "Die Skizze wird trotzdem gelöst.",
  },
  reject: {
    unnamed: "Die Skizze ist unlösbar. Die Engine hat nicht gemeldet, welche Abhängigkeiten oder Maße beteiligt sind.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    diagnosis: typeof texts;
  }
}
