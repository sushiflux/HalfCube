// German title of the command of the offset (sketch.offset.modify, defined from the module model/sketch-modify/offset.ts).
const texts = {
  sketch: {
    offset: {
      modify: "Skizze: Kurve oder Kette versetzen",
    },
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "modify-offset": typeof texts;
  }
}
