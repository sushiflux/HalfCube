// German titles of the commands of connections between parts (defined in commands/builtin-joint.ts).
const texts = {
  joint: {
    create: "Zwei Teile verbinden",
    rename: "Verbindung umbenennen",
    delete: "Verbindung löschen",
    move: "Verbindung bewegen",
    toRest: "Verbindung in die Ruhelage",
    setLimits: "Grenzen einer Verbindung festlegen",
    setSuppressed: "Verbindung unterdrücken oder einschalten",
    setVisible: "Zeichen einer Verbindung zeigen oder ausblenden",
    link: "Verbindungen verknüpfen",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    joint: typeof texts;
  }
}
