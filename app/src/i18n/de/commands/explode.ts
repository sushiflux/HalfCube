// German titles of the commands of the exploded view (commands.explode.*).
const texts = {
  explode: {
    setOffsets: "Teile in der Explosion weiterziehen",
    reset: "Von Hand Gezogenes in der Explosion zurücksetzen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    explode: typeof texts;
  }
}

export default texts;
