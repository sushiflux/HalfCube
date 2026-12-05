// German titles of the commands of moving, copying and scaling (sketch.move.modify, sketch.copy.modify, sketch.scale.modify, defined from the
// modules model/sketch-modify/move.ts, copy.ts and scale.ts).
const texts = {
  sketch: {
    move: {
      modify: "Skizze: Auswahl verschieben und drehen",
    },
    copy: {
      modify: "Skizze: Auswahl kopieren",
    },
    scale: {
      modify: "Skizze: Auswahl skalieren",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-transform": typeof texts;
  }
}
