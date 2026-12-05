// German texts the seam of the modifying tools needs on its own: the name of the offset dimension, the names of the new shape steps in the
// timeline (a trim is a step of the sketch like a rectangle) and the word for an elliptical arc. The tools bring their own pieces (modify-*.ts).
// English has to match this shape exactly (en/sketch/modify.ts is typed against it).
const texts = {
  dim: {
    offset: "Versatz",
  },
  shape: {
    trim: "Stutzen {n}",
    extend: "Dehnen {n}",
    break: "Unterbrechen {n}",
    fillet: "Abrundung {n}",
    chamfer: "Fase {n}",
    blend: "Verschmelzkurve {n}",
    offset: "Versatz {n}",
    copy: "Kopie {n}",
    ellipseArc: "Ellipsenbogen {n}",
  },
  element: {
    ellipseArc: "Ellipsenbogen",
  },
};

export default texts;

declare module "../../types.ts" {
  interface SketchMessages {
    modify: typeof texts;
  }
}
