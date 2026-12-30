// The titles of the appearance commands (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  body: {
    setAppearance: "Erscheinungsbild von Körpern oder Flächen festlegen",
    setSurface: "Oberfläche mit Muster festlegen",
    setGlow: "Teil leuchten lassen",
  },
  appearance: {
    open: "Dialog Erscheinungsbild öffnen",
    delete: "Erscheinungsbild aus dem Projekt entfernen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    appearance: typeof texts;
  }
}

export default texts;
