// The titles of the commands of the export (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  export: {
    open: "Exportieren-Dialog öffnen",
    run: "Exportieren (ohne Dialog)",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    export: typeof texts;
  }
}

export default texts;
