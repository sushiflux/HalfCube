// German problem texts of the emboss step; put into model.problem of the catalogue (core.ts). English has to match this shape exactly
// (en/problem/emboss.ts is typed against it).
//
// emboss_trimmed is a warning: the step built, a region reached beyond the border of the chosen faces and was cut off there (refs: the body
// and the chosen faces).
const texts = {
  emboss_trimmed:
    "Ein Profil ragt über den Rand der gewählten Flächen hinaus und wurde dort abgeschnitten. Wähle weitere Flächen, wenn es ganz geprägt werden soll.",
};

declare module "../../types.ts" {
  interface ProblemMessages {
    emboss: typeof texts;
  }
}

export default texts;
