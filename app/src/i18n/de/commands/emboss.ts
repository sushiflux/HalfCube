// German titles of the commands of the emboss step (emboss.create, emboss.edit; defined in steps/emboss/commands.ts).
const texts = {
  emboss: { create: "Prägen", edit: "Prägung bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    emboss: typeof texts;
  }
}
