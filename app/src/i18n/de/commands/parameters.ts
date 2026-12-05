// The titles of the commands of the parameter dialog (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  parameter: {
    comment: "Kommentar eines Parameters ändern",
    favorite: "Parameter als Favorit markieren",
    setModelValue: "Wert eines Schritts ändern",
  },
  parameters: {
    open: "Parameterdialog öffnen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    parameters: typeof texts;
  }
}

export default texts;
