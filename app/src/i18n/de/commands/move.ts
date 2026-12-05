// German titles of the commands of the move step (move.create, move.edit; defined in steps/move/commands.ts).
const texts = {
  move: { create: "Körper verschieben oder kopieren", edit: "Verschieben bearbeiten" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    move: typeof texts;
  }
}
