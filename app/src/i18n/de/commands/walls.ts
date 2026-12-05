// German titles of the commands of the wall steps (rib.create, rib.edit, web.create, web.edit; defined from steps/wall-common/commands.ts).
const texts = {
  rib: { create: "Rippe erstellen", edit: "Rippe bearbeiten" },
  web: { create: "Steg erstellen", edit: "Steg bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    walls: typeof texts;
  }
}
