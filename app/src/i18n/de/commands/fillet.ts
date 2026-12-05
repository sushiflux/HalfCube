// German titles of the commands of the fillet step (fillet.create, fillet.edit; defined in steps/fillet/commands.ts).
const texts = {
  fillet: { create: "Abrunden", edit: "Abrunden bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    fillet: typeof texts;
  }
}
