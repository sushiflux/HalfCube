// German titles of the commands of parts that are put in several times (defined in commands/builtin-occurrence.ts).
const texts = {
  occurrence: {
    insert: "Gleiches Teil noch einmal einsetzen",
    copy: "Unabhängige Kopie eines Teils",
    makeIndependent: "Teil unabhängig machen",
    move: "Teil bewegen",
    place: "Teile verschieben und drehen",
    setFixed: "Teil festhalten oder lösen",
    setVisible: "Eingesetztes Teil ein- oder ausblenden",
    rename: "Eingesetztes Teil umbenennen",
    delete: "Eingesetztes Teil löschen",
    putBack: "Teil mit der Umgebung verbinden",
    together: "Zusammen gebaute Teile gemeinsam beweglich machen",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    occurrence: typeof texts;
  }
}
