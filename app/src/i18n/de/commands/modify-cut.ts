// German titles of the commands of trimming, extending and breaking (sketch.trim.modify, sketch.extend.modify, sketch.break.modify, defined from the
// modules model/sketch-modify/trim.ts, extend.ts and break.ts) and of the command that lists the cuts a script needs for them (sketch.curveCuts).
const texts = {
  sketch: {
    trim: {
      modify: "Skizze: Kurve stutzen",
    },
    extend: {
      modify: "Skizze: Kurve dehnen",
    },
    break: {
      modify: "Skizze: Kurve unterbrechen",
    },
    curveCuts: "Skizze: Schnitte einer Kurve",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-cut": typeof texts;
  }
}
