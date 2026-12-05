// German titles of the commands of the offset face step (offsetFace.create, offsetFace.edit; defined in steps/offsetFace/commands.ts).
const texts = {
  offsetFace: { create: "Fläche versetzen", edit: "Fläche versetzen bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    offsetFace: typeof texts;
  }
}
