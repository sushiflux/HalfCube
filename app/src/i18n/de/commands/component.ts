// German titles of the commands of the components (defined in commands/builtin-component.ts).
const texts = {
  component: {
    activate: "Komponente aktivieren",
    create: "Neue Komponente",
    delete: "Komponente löschen",
    dissolve: "Komponente auflösen",
    fromGroup: "Gruppe in eine Komponente umwandeln",
    moveBodies: "Körper in eine Komponente verschieben",
    rename: "Komponente umbenennen",
    setColor: "Farbe einer Komponente ändern",
    setParent: "Komponente in eine andere einordnen",
    setVisible: "Komponente ein- oder ausblenden",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    component: typeof texts;
  }
}
