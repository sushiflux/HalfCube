// German texts of the notes a modification hands back after it was made (model/sketch-modify.ts, ModifyNote): what its rules took away and an
// offset contour that is not closed. The tool shows them in the status line after done(). They are put into sketch.* of the catalogue
// (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/modify-notes.ts is typed against it).
const texts = {
  notice: {
    /** {list}: the items joined by dropped.separator, each a dimension as "d3 (Länge)" (its kind from sketch.dim.*) or the word of a constraint (main.timeline.constraints.*). */
    modifyDropped: "Entfallen: {list}",
    offsetOpen: "Kontur nicht geschlossen: An einer Ecke neben einer angenäherten Kurve treffen sich die Kopien nicht.",
  },
  dropped: {
    separator: ", ",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    "modify-notes": typeof texts;
  }
}
