// German titles of the commands of the pattern step (pattern.create, pattern.edit; defined in steps/pattern/commands.ts).
const texts = {
  pattern: { create: "Muster", edit: "Muster bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    pattern: typeof texts;
  }
}
