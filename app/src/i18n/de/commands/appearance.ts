// The titles of the appearance commands (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  body: {
    setAppearance: "Darstellung von Körpern oder Flächen festlegen",
  },
  appearance: {
    open: "Dialog Darstellung öffnen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    appearance: typeof texts;
  }
}

export default texts;
