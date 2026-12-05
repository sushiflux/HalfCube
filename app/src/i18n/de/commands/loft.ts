// German titles of the commands of the loft step (loft.create, loft.edit; defined in steps/loft/commands.ts).
const texts = {
  loft: { create: "Erhebung", edit: "Erhebung bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    loft: typeof texts;
  }
}
