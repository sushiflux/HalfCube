// The title of the command of the import (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  import: {
    open: "Importieren-Dialog öffnen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    import: typeof texts;
  }
}

export default texts;
