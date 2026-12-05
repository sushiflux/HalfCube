// German titles of the commands of the shell step (shell.create, shell.edit; defined in steps/shell/commands.ts).
const texts = {
  shell: { create: "Schale", edit: "Schale bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    shell: typeof texts;
  }
}
