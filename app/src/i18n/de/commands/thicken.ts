// German titles of the commands of the thicken step (thicken.create, thicken.edit; defined in steps/thicken/commands.ts).
const texts = {
  thicken: { create: "Verdicken", edit: "Verdicken bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    thicken: typeof texts;
  }
}
