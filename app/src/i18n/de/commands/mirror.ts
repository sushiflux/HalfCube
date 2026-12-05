// German titles of the commands of the mirror step (mirror.create, mirror.edit; defined in steps/mirror/commands.ts).
const texts = {
  mirror: { create: "Spiegeln", edit: "Spiegeln bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    mirror: typeof texts;
  }
}
