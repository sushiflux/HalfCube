// German title of the command that sets the constraints of a whole sketch (sketch.autoConstrain); put into commands.* of the catalogue (core.ts).
const texts = {
  sketch: {
    autoConstrain: "Skizze: Abhängigkeiten automatisch setzen",
  },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "auto-constrain": typeof texts;
  }
}
