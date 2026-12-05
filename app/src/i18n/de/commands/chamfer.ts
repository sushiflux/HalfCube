// German titles of the commands of the chamfer step (chamfer.create, chamfer.edit; defined in steps/chamfer/commands.ts).
const texts = {
  chamfer: { create: "Fase", edit: "Fase bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    chamfer: typeof texts;
  }
}
