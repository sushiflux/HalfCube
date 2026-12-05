// German titles of the commands of the pipe step (pipe.create, pipe.edit; defined in steps/pipe/commands.ts).
const texts = {
  pipe: { create: "Leitung erstellen", edit: "Leitung bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    pipe: typeof texts;
  }
}
