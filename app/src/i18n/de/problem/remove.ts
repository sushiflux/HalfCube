// German problem texts of the step kind remove. Put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/remove.ts is typed against it). body_ended is said by every step that works on a body, so its words fit any of them.
const texts = {
  body_ended:
    "Ein früherer Schritt hat diesen Körper schon aus dem Ergebnis genommen ({refs}): Er wurde entfernt oder beim Kombinieren als Werkzeug verbraucht. Für diesen Schritt ist nichts mehr da, womit er arbeiten kann. Wähle einen anderen Körper oder nimm den früheren Schritt zurück.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    remove: typeof texts;
  }
}

export default texts;
