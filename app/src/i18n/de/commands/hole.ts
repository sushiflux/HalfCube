// German titles of the commands of the hole step (hole.create, hole.edit; defined in steps/hole/commands.ts).
const texts = {
  hole: { create: "Bohrung erstellen", edit: "Bohrung bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    hole: typeof texts;
  }
}
