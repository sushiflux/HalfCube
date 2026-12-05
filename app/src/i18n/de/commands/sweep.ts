// German titles of the commands of the sweep step (sweep.create, sweep.edit; defined in steps/sweep/commands.ts).
const texts = {
  sweep: { create: "Entlang Pfad", edit: "Sweep bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    sweep: typeof texts;
  }
}
