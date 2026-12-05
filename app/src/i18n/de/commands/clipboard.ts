// German titles of the commands of copying and pasting (clipboard.copy, clipboard.paste; defined in commands/builtin-clipboard.ts).
const texts = {
  clipboard: { copy: "Körper oder Skizzenelemente kopieren", paste: "Kopie am Zeiger einfügen" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    clipboard: typeof texts;
  }
}
