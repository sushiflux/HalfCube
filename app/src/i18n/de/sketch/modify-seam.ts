// German texts of the seam of the modifying tools (screens/sketch/tool.ts): the notices a tool sets after a step it made. They are put into sketch.* of
// the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/modify-seam.ts is typed against it).
const texts = {
  notice: {
    approxNotLinked: "Die Kopie ist eine feste Näherung und nicht mit der Quelle verknüpft: Ändert sich die Quelle, folgt sie nicht.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-seam": typeof texts;
  }
}
