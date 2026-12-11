// German titles of the commands of the mesh step (meshImport.create, meshImport.edit; defined in steps/meshImport/commands.ts).
const texts = {
  meshImport: { create: "Netz einfügen", edit: "Netz bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    meshImport: typeof texts;
  }
}
