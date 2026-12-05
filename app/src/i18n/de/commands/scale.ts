// German titles of the commands of the scale step (scale.create, scale.edit; defined in steps/scale/commands.ts).
const texts = {
  scale: { create: "Skalieren", edit: "Skalieren bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    scale: typeof texts;
  }
}
