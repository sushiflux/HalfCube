// The title of the command that opens the list of broken references (command list of scripts and the AI interface); put into commands.* of the catalogue (core.ts).
const texts = {
  brokenReferences: {
    open: "Defekte Bezüge anzeigen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    brokenReferences: typeof texts;
  }
}

export default texts;
