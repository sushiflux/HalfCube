// German titles of the commands of the thread step (thread.create, thread.edit; defined from steps/thread/commands.ts).
const texts = {
  thread: { create: "Gewinde erstellen", edit: "Gewinde bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    thread: typeof texts;
  }
}
