// German titles of the commands of the rendered films (commands.film.*).
const texts = {
  film: {
    start: "Film rendern",
    pause: "Film anhalten",
    resume: "Film weiterrechnen",
  },
};

declare module "../../types.ts" {
  interface CommandMessages {
    film: typeof texts;
  }
}

export default texts;
