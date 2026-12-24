// German texts of taking over the shape of another part into a sketch (screens/sketch/project/projection-tool.ts): what a click on it does, that the copy does not
// follow, and why a whole body cannot be taken. They are put into sketch.* of the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape
// exactly (en/sketch/foreign-copy.ts is typed against it).
const texts = {
  prompt: {
    projectForeign: "Anderes Teil: Ein Klick übernimmt den Umriss als feste Kopie.",
  },
  notice: {
    foreignCopied: "Als Kopie übernommen. Ändert sich das andere Teil, folgt die Kopie nicht.",
    foreignNoBody: "Von einem anderen Teil lassen sich nur Kanten und Flächen übernehmen. Schalte „Ganzer Körper“ aus.",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "foreign-copy": typeof texts;
  }
}
