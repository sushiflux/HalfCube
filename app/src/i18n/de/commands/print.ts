// The titles of the commands of "3D drucken" (S-key search, menus); put into commands.* of the catalogue (core.ts).
const texts = {
  print: {
    open: "3D drucken: Körper und Qualität wählen",
    run: "3D drucken (ohne Dialog)",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    print: typeof texts;
  }
}

export default texts;
