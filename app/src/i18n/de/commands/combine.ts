// German titles of the commands of the combine step (combine.create, combine.edit; defined in steps/combine/commands.ts).
const texts = {
  combine: { create: "Kombinieren", edit: "Kombinieren bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    combine: typeof texts;
  }
}
