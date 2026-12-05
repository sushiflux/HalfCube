// German titles of the commands of the align step (align.create, align.edit; defined in steps/align/commands.ts).
const texts = {
  align: { create: "Körper ausrichten", edit: "Ausrichten bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    align: typeof texts;
  }
}
