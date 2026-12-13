// German titles of the commands of the selection sets and of isolating (defined in commands/builtin-selection-set.ts).
const texts = {
  selectionSet: {
    create: "Auswahlsatz anlegen",
    rename: "Auswahlsatz umbenennen",
    replace: "Inhalt eines Auswahlsatzes ersetzen",
    delete: "Auswahlsatz löschen",
    select: "Auswahlsatz wählen",
  },
  view: {
    isolate: "Körper, Skizze, Komponente oder Auswahlsatz isolieren",
    endIsolation: "Isolierung beenden",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "selection-sets": typeof texts;
  }
}
