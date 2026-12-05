// German titles of the commands of the replace face step (replaceFace.create, replaceFace.edit; defined in steps/replaceFace/commands.ts).
const texts = {
  replaceFace: { create: "Fläche ersetzen", edit: "Fläche ersetzen bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    replaceFace: typeof texts;
  }
}
