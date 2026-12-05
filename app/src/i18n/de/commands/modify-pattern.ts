// German titles of the command that edits a pattern (sketch.patternEdit.modify, model/sketch-modify/pattern-edit.ts), put into commands.* of the
// catalogue (i18n/core.ts). English has to match this shape exactly (en/commands/modify-pattern.ts is typed against it).
const texts = {
  sketch: {
    patternEdit: {
      modify: "Anordnung bearbeiten",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-pattern": typeof texts;
  }
}
