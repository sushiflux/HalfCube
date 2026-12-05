// German titles of the commands of the draft step (draft.create, draft.edit; defined in steps/draft/commands.ts).
const texts = {
  draft: { create: "Formschräge", edit: "Formschräge bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    draft: typeof texts;
  }
}
