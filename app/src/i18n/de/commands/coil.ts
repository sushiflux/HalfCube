// German titles of the commands of the coil step (coil.create, coil.edit; defined in steps/coil/commands.ts).
const texts = {
  coil: { create: "Spirale erstellen", edit: "Spirale bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    coil: typeof texts;
  }
}
