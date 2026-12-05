// German title of the command behind the eyes of the browser folder "Konstruktion" (construction.setVisible; defined in commands/builtin-construction.ts).
const texts = {
  construction: { setVisible: "Konstruktion ein- oder ausblenden" },
};

export default texts;

declare module "../../types.ts" {
  interface CommandMessages {
    "construction-eye": typeof texts;
  }
}
