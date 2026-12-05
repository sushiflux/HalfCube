// German titles of the commands of the remove step and of the two tools next to it (remove.create, remove.edit, body.delete and model.recomputeAll;
// defined in steps/remove/commands.ts).
const texts = {
  remove: { create: "Entfernen", edit: "Entfernen bearbeiten" },
  body: { delete: "Körper löschen" },
  model: { recomputeAll: "Alle berechnen" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    remove: typeof texts;
  }
}
