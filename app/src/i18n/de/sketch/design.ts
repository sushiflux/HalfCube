// German texts that the design review of the sketch tools added: the notices of a click that picks nothing. They are put into sketch.* of
// the catalogue (i18n/core.ts, mergeSketchTexts). English has to match this shape exactly (en/sketch/design.ts is typed against it).

const texts = {
  notice: {
    noTangentCurve: "Dort ist keine Linie, kein Kreis und kein Bogen. Klicke eine an.",
    tangentCurveTaken: "Diese Kurve ist schon gewählt. Klicke eine andere an.",
  },
};

declare module "../../types.ts" {
  interface SketchMessages {
    design: typeof texts;
  }
}

export default texts;
