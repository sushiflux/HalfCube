// German titles of the commands of parts that come from a file (defined in commands/builtin-link.ts).
const texts = {
  linkedPart: {
    insert: "Teil aus Datei einsetzen",
    takeOver: "Neuen Stand holen",
    look: "Nach neuen Ständen sehen",
    openFile: "Datei des Teils öffnen",
    detach: "Teil von der Datei trennen",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    linkedPart: typeof texts;
  }
}
