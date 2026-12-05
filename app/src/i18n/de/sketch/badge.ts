// German words for the state of a constraint symbol at the geometry: they go into the accessible name of the symbol, so a
// screen reader hears the state that sighted users read from the rim of the symbol (dashed, heavy). Put into sketch.* of the catalogue
// (i18n/core.ts, mergeTexts). English has to match this shape exactly (en/sketch/badge.ts is typed against it).
const texts = {
  badge: {
    /** The accessible name: what the symbol is, then its state. A calm symbol (state "ok") has no state words. */
    withState: "{name}, {state}",
    state: {
      partiallyRedundant: "teilweise schon festgelegt",
      redundant: "schon festgelegt",
      conflicting: "widerspricht anderen Abhängigkeiten oder Maßen",
      lost: "Bezug verloren",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    badge: typeof texts;
  }
}
