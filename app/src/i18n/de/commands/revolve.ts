// German titles of the commands of the revolve step (revolve.create, revolve.edit; defined in steps/revolve/commands.ts).
const texts = {
  revolve: { create: "Drehen", edit: "Drehung bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    revolve: typeof texts;
  }
}
